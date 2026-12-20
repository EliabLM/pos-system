import { CashShiftStatus, PaymentType, Prisma, type SaleStatus } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { businessDayKey } from '../../domain/business-day.js';
import { RuleError, type RuleErrorKind } from '../../domain/errors.js';
import { audit, auditValues, type AuditActor } from './audit.js';
import { assertAccountNotRemoved } from './removed-account.js';
import { lockOwnShift } from './shift-close.js';
import { NOT_CLOSED, NO_ASSIGNED_STORE_MESSAGE, SHIFT_IN_CLOSING_MESSAGE, toMoney } from './shifts.js';
import { lockProducts, PRODUCT_MISSING_MESSAGE, recordStockLines } from './stock.js';

export const NO_OPEN_SHIFT_MESSAGE = 'No tienes un turno abierto en esta tienda. Abre un turno para vender';
export const OTHER_STORE_MESSAGE = 'Solo puedes registrar ventas en tu tienda asignada';
export const PAID_WITHOUT_PAYMENTS_MESSAGE = 'Una venta pagada necesita sus pagos: registra con qué pagó el cliente';
export const PAYMENTS_MISMATCH_MESSAGE = 'El total de pagos no coincide con el total de la venta';
export const PAYMENTS_OVER_TOTAL_MESSAGE = 'El total de pagos excede el total de la venta';
export const DUE_DATE_REQUIRED_MESSAGE = 'La venta a crédito necesita la fecha de vencimiento';
export const CREDIT_METHOD_MESSAGE =
  'El medio de pago Crédito ya no se usa: deja la venta a crédito y registra solo lo que el cliente pagó';
export const CUSTOMER_MISSING_MESSAGE = 'El cliente especificado no existe';
export const CUSTOMER_INACTIVE_MESSAGE = 'El cliente está desactivado: no se le puede vender';

export const priceChangedMessage = (productName: string) => `El precio de ${productName} cambió. Recarga la venta`;

export interface SaleLineInput {
  productId: string;
  unitMeasureId?: string | null | undefined;
  quantity: number;
  unitPrice?: number | undefined;
}

export interface SalePaymentInput {
  paymentMethodId: string;
  amount: number;
  reference?: string | null | undefined;
  notes?: string | null | undefined;
  paymentDate?: Date | undefined;
}

export interface CreateSaleInput {
  storeId?: string | undefined;
  sellerId: string;
  customerId?: string | null | undefined;
  status: Extract<SaleStatus, 'PAID' | 'PENDING'>;
  saleDate?: Date | undefined;
  dueDate?: Date | null | undefined;
  notes?: string | null | undefined;
  items: SaleLineInput[];
  payments: SalePaymentInput[];
}

const formatSaleNumber = (prefix: string, n: number) => `${prefix}-${String(n).padStart(6, '0')}`;

const sumOf = (amounts: Prisma.Decimal[]) => amounts.reduce((sum, amount) => sum.plus(amount), new Prisma.Decimal(0));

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

export async function holdActiveCustomer(
  tx: Prisma.TransactionClient,
  organizationId: string,
  customerId: string,
  kind: RuleErrorKind = 'INVALID',
): Promise<void> {
  const [customer] = await tx.$queryRaw<{ isActive: boolean }[]>`
    SELECT is_active AS "isActive" FROM customers
    WHERE id = ${customerId}::uuid AND organization_id = ${organizationId}::uuid AND is_deleted = false
    FOR SHARE`;
  if (!customer) throw new RuleError(kind, CUSTOMER_MISSING_MESSAGE);
  if (!customer.isActive) throw new RuleError(kind, CUSTOMER_INACTIVE_MESSAGE);
}

export async function holdNewSaleCustomer(
  tx: Prisma.TransactionClient,
  organizationId: string,
  sale: { shiftId: string; customerId: string | null },
  customerId: string | null | undefined,
): Promise<void> {
  if (!customerId || customerId === sale.customerId) return;
  await tx.$queryRaw`SELECT "id" FROM "cash_shifts" WHERE "id" = ${sale.shiftId}::uuid FOR SHARE`;
  await holdActiveCustomer(tx, organizationId, customerId);
}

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

export interface CheckedLine {
  productId: string;
  unitMeasureId?: string | null | undefined;
  quantity: number;
  listPrice: Prisma.Decimal;
  unitPrice: Prisma.Decimal;
  subtotal: Prisma.Decimal;
}

export interface CheckedSale {
  storeId: string;
  sellerId: string;
  customerId: string | null;
  shiftId: string;
  cashRegisterId: string;
  lines: CheckedLine[];
  total: Prisma.Decimal;
  payments: (Omit<SalePaymentInput, 'amount'> & { amount: Prisma.Decimal })[];
  paid: Prisma.Decimal;
}

export async function checkSale(tx: Prisma.TransactionClient, actor: Actor, input: CreateSaleInput): Promise<CheckedSale> {
  const orgId = actor.organizationId;
  if (input.items.length === 0) throw new RuleError('INVALID', 'La venta debe tener al menos un artículo');
  if (input.status === 'PENDING' && !input.dueDate) throw new RuleError('INVALID', DUE_DATE_REQUIRED_MESSAGE);
  if (input.status === 'PAID' && input.payments.length === 0) {
    throw new RuleError('INVALID', PAID_WITHOUT_PAYMENTS_MESSAGE);
  }

  await assertAccountNotRemoved(tx, actor.userId);
  const storeId = await saleStore(tx, actor, input.storeId);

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

  if (actor.role === 'ADMIN') {
    const stale = input.items.find(
      (item) => item.unitPrice !== undefined && !productOf(item.productId).salePrice.equals(toMoney(item.unitPrice)),
    );
    if (stale) throw new RuleError('FORBIDDEN', priceChangedMessage(productOf(stale.productId).name));
  }
  const lines = input.items
    .map((item) => {
      const listPrice = productOf(item.productId).salePrice;
      const unitPrice = item.unitPrice === undefined ? listPrice : toMoney(item.unitPrice);
      return {
        productId: item.productId,
        unitMeasureId: item.unitMeasureId,
        quantity: item.quantity,
        listPrice,
        unitPrice,
        subtotal: unitPrice.times(item.quantity),
      };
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

  const shift = await lockOwnShift(tx, actor, { storeId });
  if (!shift) throw new RuleError('CONFLICT', NO_OPEN_SHIFT_MESSAGE);
  if (shift.status === CashShiftStatus.CLOSING) throw new RuleError('CONFLICT', SHIFT_IN_CLOSING_MESSAGE);

  if (input.customerId) await holdActiveCustomer(tx, orgId, input.customerId);

  return {
    storeId,
    sellerId: seller.id,
    customerId: input.customerId ?? null,
    shiftId: shift.id,
    cashRegisterId: shift.cashRegisterId,
    lines,
    total,
    payments,
    paid,
  };
}

export interface RecordSaleOptions {
  beforeStockOut?: (sale: { id: string; saleNumber: string }) => Promise<void>;
  productGone?: RuleError;
  decidedBy?: AuditActor;
}

export async function createSale(
  tx: Prisma.TransactionClient,
  actor: Actor,
  input: CreateSaleInput,
): Promise<{ id: string; saleNumber: string }> {
  return recordSale(tx, actor, await checkSale(tx, actor, input), input);
}

export async function recordSale(
  tx: Prisma.TransactionClient,
  actor: Actor,
  checked: CheckedSale,
  input: Pick<CreateSaleInput, 'status' | 'saleDate' | 'dueDate' | 'notes'>,
  { beforeStockOut, productGone = new RuleError('INVALID', PRODUCT_MISSING_MESSAGE), decidedBy = actor }: RecordSaleOptions = {},
): Promise<{ id: string; saleNumber: string }> {
  const orgId = actor.organizationId;
  const { storeId, sellerId, customerId, shiftId, cashRegisterId, lines, total, payments, paid } = checked;

  const counter = await tx.store.update({
    where: { id: storeId, organizationId: orgId, isDeleted: false },
    data: { lastSaleNumber: { increment: 1 } },
    select: { saleNumberPrefix: true, lastSaleNumber: true },
  });
  const saleNumber = formatSaleNumber(counter.saleNumberPrefix, counter.lastSaleNumber);

  const locked = await lockProducts(
    tx,
    orgId,
    lines.map((line) => line.productId),
  );
  const costOf = new Map(locked.map((product) => [product.id, new Prisma.Decimal(product.cost)]));
  const unitCostOf = (productId: string) => {
    const cost = costOf.get(productId);
    if (cost === undefined) throw productGone;
    return cost;
  };

  const settled = input.status === 'PAID' || (total.greaterThan(0) && paid.equals(total));

  const now = new Date();
  const saleDate = input.saleDate ?? now;
  const backdated = businessDayKey(saleDate) < businessDayKey(now);

  const sale = await tx.sale.create({
    data: {
      organizationId: orgId,
      storeId,
      userId: actor.userId,
      sellerId,
      shiftId,
      customerId,
      status: settled ? 'PAID' : input.status,
      saleDate,
      dueDate: input.status === 'PENDING' ? (input.dueDate ?? null) : null,
      paidDate: settled ? now : null,
      notes: input.notes ?? null,
      saleNumber,
      subtotal: total,
      total,
    },
    select: { id: true, saleNumber: true, status: true, saleDate: true, dueDate: true, notes: true },
  });

  const items = lines.map((line) => ({
    productId: line.productId,
    unitMeasureId: line.unitMeasureId ?? null,
    quantity: line.quantity,
    unitPrice: line.unitPrice,
    unitCost: unitCostOf(line.productId),
    subtotal: line.subtotal,
  }));
  await tx.saleItem.createMany({ data: items.map((item) => ({ saleId: sale.id, ...item })) });

  await audit(tx, decidedBy, 'sale.created', {
    targetType: 'sale',
    targetId: sale.id,
    storeId,
    newValues: auditValues({
      saleNumber,
      status: sale.status,
      userId: actor.userId,
      storeId,
      cashRegisterId,
      shiftId,
      sellerId,
      customerId,
      saleDate: sale.saleDate,
      dueDate: sale.dueDate,
      notes: sale.notes,
      total,
      items,
      payments: payments.map((payment) => ({
        paymentMethodId: payment.paymentMethodId,
        amount: payment.amount,
        reference: payment.reference ?? null,
      })),
    }),
  });

  const repriced = [
    ['sale.discount_applied', lines.filter((line) => line.unitPrice.lessThan(line.listPrice))],
    ['sale.price_raised', lines.filter((line) => line.unitPrice.greaterThan(line.listPrice))],
  ] as const;
  for (const [event, changed] of repriced) {
    if (changed.length === 0) continue;
    await audit(tx, decidedBy, event, {
      targetType: 'sale',
      targetId: sale.id,
      storeId,
      oldValues: auditValues({
        items: changed.map((line) => ({ productId: line.productId, unitPrice: line.listPrice })),
      }),
      newValues: auditValues({
        items: changed.map((line) => ({ productId: line.productId, quantity: line.quantity, unitPrice: line.unitPrice })),
      }),
    });
  }

  await beforeStockOut?.({ id: sale.id, saleNumber });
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
        shiftId,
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
