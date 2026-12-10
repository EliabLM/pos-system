import { CashShiftStatus, PaymentType, Prisma, type SaleStatus } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { businessDayKey } from '../../domain/business-day.js';
import { RuleError } from '../../domain/errors.js';
import { audit } from './audit.js';
import { lockOwnShift } from './shift-close.js';
import { NOT_CLOSED, NO_ASSIGNED_STORE_MESSAGE, SHIFT_IN_CLOSING_MESSAGE, toMoney } from './shifts.js';
import { recordStockLines } from './stock.js';

/**
 * Ventas (GLOSSARY.md), shared by the web and the API (ADR 0002). Creating one:
 * - needs an open shift of the actor, whose store the sale belongs to (ADR
 *   0001); a shift in closing sells nothing;
 * - an ADMIN sells only in its store and at the list price: another price means
 *   it changed while the sale was being put together. The OWNER sets the price
 *   of a line, and a price below the list one is audited;
 * - products, units of measure, payment methods, seller and customer are of the
 *   organization and active;
 * - a paid sale carries payments that add up exactly to its total; a venta a
 *   crédito carries its due date and may carry a first payment, never more than
 *   the total; the «Crédito» payment method is rejected: credit is said with
 *   the status of the sale;
 * - stock is checked and taken inside the transaction, and the number is the
 *   next one of the store's counter.
 *
 * `createSale` runs inside the caller's transaction (`runIdempotent()` in the
 * API) and reads everything before its first write, so a rule that says no
 * never follows a database error (ADR 0003).
 */
export const NO_OPEN_SHIFT_MESSAGE = 'No tienes un turno abierto en esta tienda. Abre un turno para vender';
export const OTHER_STORE_MESSAGE = 'Solo puedes registrar ventas en tu tienda asignada';
export const PAID_WITHOUT_PAYMENTS_MESSAGE = 'Una venta pagada necesita sus pagos: registra con qué pagó el cliente';
export const PAYMENTS_MISMATCH_MESSAGE = 'El total de pagos no coincide con el total de la venta';
export const PAYMENTS_OVER_TOTAL_MESSAGE = 'El total de pagos excede el total de la venta';
export const DUE_DATE_REQUIRED_MESSAGE = 'La venta a crédito necesita la fecha de vencimiento';
export const CREDIT_METHOD_MESSAGE =
  'El medio de pago Crédito ya no se usa: deja la venta a crédito y registra solo lo que el cliente pagó';
export const SALE_NOT_FOUND_MESSAGE = 'Venta no encontrada';

export const priceChangedMessage = (productName: string) => `El precio de ${productName} cambió. Recarga la venta`;

export interface SaleLineInput {
  productId: string;
  unitMeasureId?: string | null | undefined;
  /** A positive whole number. */
  quantity: number;
  /** Only the OWNER changes it; without it, the list price. */
  unitPrice?: number | undefined;
}

export interface SalePaymentInput {
  paymentMethodId: string;
  /** Greater than zero. */
  amount: number;
  reference?: string | null | undefined;
  notes?: string | null | undefined;
  paymentDate?: Date | undefined;
}

export interface CreateSaleInput {
  /** The web says the store it sells in; without it, the store of the actor's open shift. */
  storeId?: string | undefined;
  sellerId: string;
  customerId?: string | null | undefined;
  /** `PENDING` is a venta a crédito. */
  status: Extract<SaleStatus, 'PAID' | 'PENDING'>;
  /** A past date is a sale typed in late (#198); without it, now. */
  saleDate?: Date | undefined;
  /** Required for a venta a crédito. */
  dueDate?: Date | null | undefined;
  notes?: string | null | undefined;
  items: SaleLineInput[];
  payments: SalePaymentInput[];
}

const formatSaleNumber = (prefix: string, n: number) => `${prefix}-${String(n).padStart(6, '0')}`;

const sumOf = (amounts: Prisma.Decimal[]) => amounts.reduce((sum, amount) => sum.plus(amount), new Prisma.Decimal(0));

/** The store the actor sells in: the one it says, or the one of its open shift. */
async function saleStore(tx: Prisma.TransactionClient, actor: Actor, storeId: string | undefined): Promise<string> {
  if (actor.role === 'ADMIN' && !actor.storeId) throw new RuleError('FORBIDDEN', NO_ASSIGNED_STORE_MESSAGE);
  let store = storeId;
  if (!store) {
    const shift = await tx.cashShift.findFirst({
      where: { organizationId: actor.organizationId, openedById: actor.userId, status: NOT_CLOSED },
      select: { cashRegister: { select: { storeId: true } } },
    });
    if (!shift) throw new RuleError('CONFLICT', NO_OPEN_SHIFT_MESSAGE);
    store = shift.cashRegister.storeId;
  }
  if (actor.role === 'ADMIN' && store !== actor.storeId) throw new RuleError('FORBIDDEN', OTHER_STORE_MESSAGE);
  const found = await tx.store.findFirst({
    where: { id: store, organizationId: actor.organizationId, isDeleted: false },
    select: { id: true },
  });
  if (!found) throw new RuleError('INVALID', 'La tienda especificada no existe');
  return found.id;
}

/** The payments as they are stored: amounts in cents, every method of the organization, active and not «Crédito». */
async function checkPayments(tx: Prisma.TransactionClient, actor: Actor, payments: SalePaymentInput[]) {
  const methodIds = [...new Set(payments.map((payment) => payment.paymentMethodId))];
  if (methodIds.length > 0) {
    const methods = await tx.paymentMethod.findMany({
      where: { id: { in: methodIds }, organizationId: actor.organizationId, isDeleted: false, isActive: true },
      select: { id: true, type: true },
    });
    if (methods.length !== methodIds.length) throw new RuleError('INVALID', 'Uno o más métodos de pago no son válidos');
    if (methods.some((method) => method.type === PaymentType.CREDIT)) throw new RuleError('INVALID', CREDIT_METHOD_MESSAGE);
  }
  return payments.map((payment) => ({ ...payment, amount: toMoney(payment.amount) }));
}

/** Creates the sale and returns its id. Takes the transaction of the entry. */
export async function createSale(
  tx: Prisma.TransactionClient,
  actor: Actor,
  input: CreateSaleInput,
): Promise<{ id: string; saleNumber: string }> {
  const orgId = actor.organizationId;
  if (input.items.length === 0) throw new RuleError('INVALID', 'La venta debe tener al menos un artículo');
  if (input.status === 'PENDING' && !input.dueDate) throw new RuleError('INVALID', DUE_DATE_REQUIRED_MESSAGE);
  if (input.status === 'PAID' && input.payments.length === 0) {
    throw new RuleError('INVALID', PAID_WITHOUT_PAYMENTS_MESSAGE);
  }

  const storeId = await saleStore(tx, actor, input.storeId);

  if (input.customerId) {
    const customer = await tx.customer.findFirst({
      where: { id: input.customerId, organizationId: orgId, isDeleted: false },
      select: { id: true },
    });
    if (!customer) throw new RuleError('INVALID', 'El cliente especificado no existe');
  }

  const productIds = [...new Set(input.items.map((item) => item.productId))];
  const products = await tx.product.findMany({
    where: { id: { in: productIds }, organizationId: orgId, isDeleted: false, isActive: true },
    select: { id: true, name: true, salePrice: true },
  });
  if (products.length !== productIds.length) {
    throw new RuleError('INVALID', 'Uno o más productos no existen o están inactivos');
  }
  const productById = new Map(products.map((product) => [product.id, product]));
  const productOf = (id: string) => productById.get(id) as (typeof products)[number];

  const unitMeasureIds = [...new Set(input.items.flatMap((item) => (item.unitMeasureId ? [item.unitMeasureId] : [])))];
  if (unitMeasureIds.length > 0) {
    const units = await tx.unitMeasure.count({
      where: { id: { in: unitMeasureIds }, organizationId: orgId, isDeleted: false },
    });
    if (units !== unitMeasureIds.length) throw new RuleError('INVALID', 'Una o más unidades de medida no existen');
  }

  // An ADMIN sells at the list price: another one means it changed meanwhile.
  if (actor.role === 'ADMIN') {
    const stale = input.items.find(
      (item) => item.unitPrice !== undefined && !productOf(item.productId).salePrice.equals(toMoney(item.unitPrice)),
    );
    if (stale) throw new RuleError('FORBIDDEN', priceChangedMessage(productOf(stale.productId).name));
  }
  // Lines in product order: two sales of the same products lock them in the same order.
  const lines = input.items
    .map((item) => {
      const listPrice = productOf(item.productId).salePrice;
      const unitPrice = item.unitPrice === undefined ? listPrice : toMoney(item.unitPrice);
      return { ...item, listPrice, unitPrice, subtotal: unitPrice.times(item.quantity) };
    })
    .sort((a, b) => a.productId.localeCompare(b.productId));
  const total = sumOf(lines.map((line) => line.subtotal));

  const payments = await checkPayments(tx, actor, input.payments);
  const paid = sumOf(payments.map((payment) => payment.amount));
  if (paid.greaterThan(total)) throw new RuleError('INVALID', PAYMENTS_OVER_TOTAL_MESSAGE);
  if (input.status === 'PAID' && !paid.equals(total)) throw new RuleError('INVALID', PAYMENTS_MISMATCH_MESSAGE);

  const seller = await tx.seller.findFirst({
    where: { id: input.sellerId, organizationId: orgId, isActive: true, isDeleted: false },
    select: { id: true },
  });
  if (!seller) throw new RuleError('INVALID', 'El vendedor no existe o está inactivo');

  // ADR 0001: locked, so a count waits for this sale or this sale sees the count.
  const shift = await lockOwnShift(tx, actor, { storeId });
  if (!shift) throw new RuleError('CONFLICT', NO_OPEN_SHIFT_MESSAGE);
  if (shift.status === CashShiftStatus.CLOSING) throw new RuleError('CONFLICT', SHIFT_IN_CLOSING_MESSAGE);

  // Atomic counter (UPDATE … RETURNING): locks the store row until the commit,
  // so its sales are numbered in order and a rollback consumes no number.
  const counter = await tx.store.update({
    where: { id: storeId, organizationId: orgId, isDeleted: false },
    data: { lastSaleNumber: { increment: 1 } },
    select: { saleNumberPrefix: true, lastSaleNumber: true },
  });
  const saleNumber = formatSaleNumber(counter.saleNumberPrefix, counter.lastSaleNumber);

  // A sale dated on a past business day was collected that day (#198).
  const now = new Date();
  const saleDate = input.saleDate ?? now;
  const backdated = businessDayKey(saleDate) < businessDayKey(now);

  const sale = await tx.sale.create({
    data: {
      organizationId: orgId,
      storeId,
      userId: actor.userId,
      sellerId: seller.id,
      shiftId: shift.id,
      customerId: input.customerId ?? null,
      status: input.status,
      saleDate,
      dueDate: input.status === 'PENDING' ? (input.dueDate ?? null) : null,
      paidDate: input.status === 'PAID' ? now : null,
      notes: input.notes ?? null,
      saleNumber,
      subtotal: total,
      total,
    },
    select: { id: true, saleNumber: true, storeId: true },
  });

  await tx.saleItem.createMany({
    data: lines.map((line) => ({
      saleId: sale.id,
      productId: line.productId,
      unitMeasureId: line.unitMeasureId ?? null,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      subtotal: line.subtotal,
    })),
  });

  // #27: lines sold below the list price.
  const discounted = lines.filter((line) => line.unitPrice.lessThan(line.listPrice));
  if (discounted.length > 0) {
    await audit(tx, actor, 'sale.discount_applied', {
      targetType: 'sale',
      targetId: sale.id,
      storeId,
      newValues: {
        saleNumber,
        items: discounted.map((line) => ({
          productId: line.productId,
          quantity: line.quantity,
          listPrice: Number(line.listPrice),
          unitPrice: Number(line.unitPrice),
        })),
      },
    });
  }

  await recordStockLines(
    tx,
    actor,
    lines.map((line) => ({
      productId: line.productId,
      storeId,
      type: 'OUT' as const,
      quantity: line.quantity,
      reason: `Venta ${saleNumber}`,
      reference: sale.id,
    })),
  );

  if (payments.length > 0) {
    await tx.salePayment.createMany({
      data: payments.map((payment) => ({
        saleId: sale.id,
        shiftId: shift.id,
        paymentMethodId: payment.paymentMethodId,
        amount: payment.amount,
        reference: payment.reference ?? null,
        notes: payment.notes ?? null,
        paymentDate: backdated ? saleDate : (payment.paymentDate ?? now),
      })),
    });
  }

  return { id: sale.id, saleNumber };
}

export const saleDetailInclude = {
  store: { select: { id: true, name: true } },
  seller: { select: { id: true, name: true } },
  customer: { select: { id: true, firstName: true, lastName: true } },
  user: { select: { id: true, name: true } },
  saleItems: {
    where: { isDeleted: false },
    include: { product: { select: { id: true, name: true, sku: true } } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  },
  salePayments: {
    where: { isDeleted: false },
    include: { paymentMethod: { select: { id: true, name: true, type: true } } },
    orderBy: [{ paymentDate: 'asc' }, { id: 'asc' }],
  },
} satisfies Prisma.SaleInclude;

export type SaleWithRelations = Prisma.SaleGetPayload<{ include: typeof saleDetailInclude }>;

export interface SaleDetail extends SaleWithRelations {
  /** What its payments add up to. */
  paid: Prisma.Decimal;
  /** Saldo por cobrar: total minus payments; 0 for a cancelled sale. */
  balance: Prisma.Decimal;
  /** A venta a crédito past its due date with something still to collect. */
  overdue: boolean;
}

/** A sale the actor may read (an ADMIN, only of its store), or null. */
export async function findSale(
  db: Pick<Prisma.TransactionClient, 'sale'>,
  actor: Actor,
  id: string,
): Promise<SaleDetail | null> {
  if (actor.role === 'ADMIN' && !actor.storeId) return null;
  const sale = await db.sale.findFirst({
    where: {
      id,
      organizationId: actor.organizationId,
      isDeleted: false,
      ...(actor.role === 'ADMIN' ? { storeId: actor.storeId as string } : {}),
    },
    include: saleDetailInclude,
  });
  if (!sale) return null;
  const paid = sumOf(sale.salePayments.map((payment) => payment.amount));
  const balance = sale.status === 'CANCELLED' ? new Prisma.Decimal(0) : Prisma.Decimal.max(sale.total.minus(paid), 0);
  const overdue =
    (sale.status === 'PENDING' || sale.status === 'OVERDUE') &&
    balance.greaterThan(0) &&
    sale.dueDate !== null &&
    businessDayKey(sale.dueDate) < businessDayKey(new Date());
  return { ...sale, paid, balance, overdue };
}
