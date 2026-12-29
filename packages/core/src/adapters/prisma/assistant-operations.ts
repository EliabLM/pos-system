import { CashShiftStatus, PaymentType, type Prisma, type PrismaClient } from '../../generated/prisma/client.js';
import type { Actor, AssistantChannel } from '../../domain/actor.js';
import { businessDayKey, businessDayStart } from '../../domain/business-day.js';
import { RuleError } from '../../domain/errors.js';
import { foldName, matchByName } from '../../domain/name-match.js';
import { customerWhere } from './customers.js';
import {
  approvePendingSale,
  createSaleApprovingShortages,
  findPendingSale,
  ONLY_OWNER_DECIDES_MESSAGE,
  PENDING_SALE_NOT_FOUND_MESSAGE,
  rejectPendingSale,
  requestSaleApproval,
  type PendingSaleRecord,
} from './pending-sales.js';
import { purchasePayable } from '../../domain/purchase-payable.js';
import { getCreditWarning, type CreditWarning } from './customer-credit-warning.js';
import { findPurchase, receivePurchase, PURCHASE_NOT_FOUND_MESSAGE } from './purchases.js';
import { addSalePayment } from './sale-payments.js';
import { findSale, SALE_NOT_FOUND_MESSAGE } from './sale-queries.js';
import { findSalesStore, storeLabels } from './sales-day.js';
import { checkSale, createSale, CUSTOMER_REQUIRED_MESSAGE, DUE_DATE_REQUIRED_MESSAGE, type CreateSaleInput } from './sales.js';
import { recordShiftMovement } from './shift-movements.js';
import { findCurrentShift, getShiftOptions, openShift, SHIFT_IN_CLOSING_MESSAGE, toMoney, type ShiftWithRelations } from './shifts.js';
import { stockShortages } from './stock.js';

export const NO_SHIFT_FOR_ASSISTANT_MESSAGE =
  'No tienes un turno abierto. Primero abre uno: dime en qué caja y con qué base, y lo preparo con preparar_apertura';
export const ADMIN_LIST_PRICE_MESSAGE =
  'Solo el propietario cambia el precio de venta: el administrador vende a precio de lista';
export const NO_OWN_SELLER_MESSAGE = 'No tienes un vendedor propio activo. Dime a nombre de qué vendedor va la venta';
export const NO_CASH_METHOD_MESSAGE = 'No hay un medio de pago en efectivo activo. Dime con qué pagó el cliente';
export const NO_FREE_REGISTER_MESSAGE = 'No hay cajas libres donde abrir un turno';
export const OTHER_STORE_NAMED_MESSAGE = 'Solo puedes nombrar tu tienda asignada';
export const RECEIVE_OWNER_ONLY_MESSAGE = 'Las compras a proveedores son solo para el propietario';
export const PREPARE_AGAIN = 'Prepara la operación de nuevo para ver el resumen actualizado';
export const PREVIEW_BUSY_MESSAGE =
  'No pude preparar la vista previa porque hay otra operación en curso sobre esos datos. Intenta de nuevo en unos segundos';

export const priceChangedSincePreviewMessage = (product: string, before: number, now: number) =>
  `El precio de ${product} cambió desde la vista previa (${pesos(before)} → ${pesos(now)}). No registré nada. ${PREPARE_AGAIN}`;
export const stockChangedSincePreviewMessage = (product: string) =>
  `El stock de ${product} cambió desde la vista previa. No registré nada. ${PREPARE_AGAIN}`;

const pesos = (amount: number) => `$${amount.toLocaleString('es-CO', { maximumFractionDigits: 2 })}`;
const money = (value: Prisma.Decimal | number) => toMoney(value).toNumber();

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CANDIDATES = 3;

type Db = PrismaClient;
type Tx = Prisma.TransactionClient;

export interface SaleOperation {
  kind: 'sale';
  sellerId: string;
  customerId: string | null;
  credit: boolean;
  dueDate: string | null;
  notes: string | null;
  lines: { productId: string; quantity: number; unitPrice: number; listPrice: number }[];
  payments: { paymentMethodId: string; amount: number }[];
  missing: { productId: string; units: number }[];
}

export interface PaymentOperation {
  kind: 'payment';
  saleId: string;
  paymentMethodId: string;
  amount: number;
  reference: string | null;
}

export interface OpeningOperation {
  kind: 'opening';
  cashRegisterId: string;
  base: number;
}

export interface MovementOperation {
  kind: 'movement';
  shiftId: string;
  type: 'DEPOSIT' | 'WITHDRAWAL';
  amount: number;
  reason: string;
}

export interface DecisionOperation {
  kind: 'decision';
  pendingSaleId: string;
  decision: 'APPROVE' | 'REJECT';
  missing: { productId: string; units: number }[];
}

export interface ReceiptOperation {
  kind: 'receipt';
  purchaseId: string;
}

export type AssistantOperation =
  | SaleOperation
  | PaymentOperation
  | OpeningOperation
  | MovementOperation
  | DecisionOperation
  | ReceiptOperation;

export type SaleOutcome = 'SALE' | 'APPROVAL' | 'APPROVE_SHORTAGE';

export interface SalePreview {
  creditWarning: CreditWarning | null;
  store: string;
  cashRegister: string;
  seller: string;
  customer: string | null;
  credit: boolean;
  dueDate: string | null;
  lines: { product: string; quantity: number; unitPrice: number; listPrice: number; subtotal: number }[];
  total: number;
  payments: { method: string; amount: number }[];
  paid: number;
  balance: number;
  outcome: SaleOutcome;
  shortages: { product: string; requested: number; available: number; missing: number }[];
}

export interface PaymentPreview {
  saleNumber: string;
  store: string;
  customer: string | null;
  method: string;
  amount: number;
  balanceBefore: number;
  balanceAfter: number;
}

export interface OpeningPreview {
  cashRegister: string;
  store: string;
  base: number;
  lastCountedCash: number | null;
  difference: number | null;
}

export interface MovementPreview {
  type: 'DEPOSIT' | 'WITHDRAWAL';
  amount: number;
  reason: string;
  cashRegister: string;
  store: string;
}

export interface DecisionPreview {
  decision: 'APPROVE' | 'REJECT';
  pendingSaleId: string;
  requestedBy: string;
  store: string;
  seller: string;
  customer: string | null;
  credit: boolean;
  dueDate: string | null;
  lines: { product: string; quantity: number; unitPrice: number }[];
  total: number;
  payments: { method: string; amount: number }[];
  shortages: SalePreview['shortages'];
}

export interface ReceiptPreview {
  purchaseId: string;
  purchaseNumber: string;
  supplier: string;
  total: number;
  paid: number;
  balance: number;
  items: { product: string; quantity: number; unitCost: number; subtotal: number }[];
}

export interface Prepared<Operation extends AssistantOperation, Preview> {
  operation: Operation;
  preview: Preview;
}

export type ConfirmedOperation =
  | {
      kind: 'sale';
      saleId: string;
      saleNumber: string;
      store: string;
      total: number;
      paid: number;
      balance: number;
      credit: boolean;
      dueDate: string | null;
      entries: { product: string; units: number }[];
    }
  | { kind: 'approval'; pendingSaleId: string; total: number; shortages: { product: string; missing: number }[] }
  | { kind: 'payment'; saleId: string; saleNumber: string; amount: number; balance: number; method: string }
  | { kind: 'opening'; shiftId: string; cashRegister: string; store: string; base: number }
  | { kind: 'movement'; movementId: string; type: 'DEPOSIT' | 'WITHDRAWAL'; amount: number; reason: string; cashRegister: string }
  | {
      kind: 'approved';
      pendingSaleId: string;
      saleId: string;
      saleNumber: string;
      store: string;
      requestedBy: string;
      total: number;
      paid: number;
      balance: number;
      credit: boolean;
      dueDate: string | null;
      entries: { product: string; units: number }[];
    }
  | { kind: 'rejected'; pendingSaleId: string; store: string; requestedBy: string; total: number }
  | {
      kind: 'received';
      purchaseId: string;
      purchaseNumber: string;
      supplier: string;
      total: number;
      paid: number;
      balance: number;
      items: { product: string; quantity: number }[];
      belowCost: {
        productId: string;
        product: string;
        previousCost: number;
        costPrice: number;
        salePrice: number;
        lossPerUnit: number;
        alreadyBelowCost: boolean;
      }[];
    };

const DRY_RUN_LOCK_TIMEOUT = '2s';
const DRY_RUN_LIMITS = { maxWait: 2_000, timeout: 4_000 };

const timedOut = (error: unknown) =>
  error instanceof Error &&
  (('code' in error && error.code === 'P2028') || /55P03|lock timeout/i.test(error.message));

async function dryRun<T>(db: Db, work: (tx: Tx) => Promise<T>): Promise<T> {
  const box: { done: boolean; value?: T } = { done: false };
  const rollback = new Error('dry run');
  try {
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('lock_timeout', ${DRY_RUN_LOCK_TIMEOUT}, true)`;
      box.value = await work(tx);
      box.done = true;
      throw rollback;
    }, DRY_RUN_LIMITS);
  } catch (error) {
    if (timedOut(error)) throw new RuleError('CONFLICT', PREVIEW_BUSY_MESSAGE);
    if (error !== rollback) throw error;
  }
  if (!box.done) throw new Error('dry run without result');
  return box.value as T;
}

function pick<T>(matches: T[], { notFound, ambiguous }: { notFound: string; ambiguous: (some: T[]) => string }): T {
  const [first] = matches;
  if (!first) throw new RuleError('NOT_FOUND', notFound);
  if (matches.length > 1) throw new RuleError('INVALID', ambiguous(matches.slice(0, CANDIDATES)));
  return first;
}

const sortedStores = (names: string[]) => [...new Set(names)].sort((a, b) => a.localeCompare(b, 'es'));

const askStore = (what: string, stores: string) => `${what} en varias tiendas: ${stores}. ¿De qué tienda?`;

const words = (text: string) => text.trim().split(/\s+/).filter(Boolean);
const containsAll = (field: string, text: string) =>
  words(text).map((word) => ({ [field]: { contains: word, mode: 'insensitive' as const } }));

async function requireOpenShift(db: Pick<Db, 'cashShift'>, actor: Actor): Promise<ShiftWithRelations> {
  const shift = await findCurrentShift(db, actor);
  if (!shift) throw new RuleError('CONFLICT', NO_SHIFT_FOR_ASSISTANT_MESSAGE);
  if (shift.status === CashShiftStatus.CLOSING) throw new RuleError('CONFLICT', SHIFT_IN_CLOSING_MESSAGE);
  return shift;
}

const productSelect = { id: true, name: true, salePrice: true, currentStock: true } satisfies Prisma.ProductSelect;
type FoundProduct = Prisma.ProductGetPayload<{ select: typeof productSelect }>;

async function resolveProduct(db: Tx, actor: Actor, text: string): Promise<FoundProduct> {
  const active = { organizationId: actor.organizationId, isDeleted: false, isActive: true };
  const wanted = text.trim();
  if (UUID.test(wanted)) {
    const byId = await db.product.findFirst({ where: { ...active, id: wanted }, select: productSelect });
    if (byId) return byId;
  }
  const exact = await db.product.findMany({
    where: {
      ...active,
      OR: [{ sku: { equals: wanted, mode: 'insensitive' } }, { barcode: { equals: wanted, mode: 'insensitive' } }],
    },
    select: productSelect,
    take: CANDIDATES + 1,
  });
  const byName = async () => {
    const same = await db.product.findMany({
      where: { ...active, name: { equals: wanted, mode: 'insensitive' } },
      select: productSelect,
      take: 2,
    });
    if (same.length === 1) return same;
    return db.product.findMany({
      where: { ...active, AND: containsAll('name', wanted) },
      select: productSelect,
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      take: CANDIDATES + 1,
    });
  };
  return pick(exact.length > 0 ? exact : await byName(), {
    notFound: `No encontré el producto «${wanted}». Dime otro nombre, su SKU o su código de barras`,
    ambiguous: (some) =>
      `Hay varios productos parecidos a «${wanted}»: ${some
        .map((product) => `${product.name} (${pesos(product.salePrice.toNumber())}, stock ${product.currentStock})`)
        .join('; ')}. ¿Cuál es?`,
  });
}

async function resolveCustomer(db: Tx, actor: Actor, text: string): Promise<{ id: string; name: string }> {
  const wanted = text.trim();
  const select = { id: true, firstName: true, lastName: true, document: true } satisfies Prisma.CustomerSelect;
  const where = customerWhere(actor, { status: 'active' });
  const byId = UUID.test(wanted) ? await db.customer.findFirst({ where: { ...where, id: wanted }, select }) : null;
  const document = byId
    ? []
    : await db.customer.findMany({
        where: { ...where, OR: [{ document: wanted }, { phone: wanted }] },
        select,
        take: CANDIDATES + 1,
      });
  const matches = byId
    ? [byId]
    : document.length > 0
      ? document
      : await db.customer.findMany({
          where: customerWhere(actor, { status: 'active', search: wanted }),
          select,
          orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }, { id: 'asc' }],
          take: CANDIDATES + 1,
        });
  const nameOf = (customer: (typeof matches)[number]) => `${customer.firstName} ${customer.lastName}`.trim();
  const customer = pick(matches, {
    notFound: `No encontré el cliente «${wanted}». Dime su nombre, documento o teléfono`,
    ambiguous: (some) =>
      `Hay varios clientes parecidos a «${wanted}»: ${some
        .map((one) => `${nameOf(one)}${one.document ? ` (${one.document})` : ''}`)
        .join('; ')}. ¿Cuál es?`,
  });
  return { id: customer.id, name: nameOf(customer) };
}

async function resolveSeller(db: Tx, actor: Actor, text: string | undefined): Promise<{ id: string; name: string }> {
  const active = { organizationId: actor.organizationId, isActive: true, isDeleted: false };
  if (!text?.trim()) {
    const own = await db.seller.findFirst({ where: { ...active, userId: actor.userId }, select: { id: true, name: true } });
    if (!own) throw new RuleError('INVALID', NO_OWN_SELLER_MESSAGE);
    return own;
  }
  const wanted = text.trim();
  const same = await db.seller.findMany({
    where: { ...active, name: { equals: wanted, mode: 'insensitive' } },
    select: { id: true, name: true },
    take: 2,
  });
  const matches =
    same.length === 1
      ? same
      : await db.seller.findMany({
          where: { ...active, AND: containsAll('name', wanted) },
          select: { id: true, name: true },
          orderBy: [{ name: 'asc' }, { id: 'asc' }],
          take: CANDIDATES + 1,
        });
  return pick(matches, {
    notFound: `No encontré un vendedor activo llamado «${wanted}»`,
    ambiguous: (some) => `Hay varios vendedores parecidos a «${wanted}»: ${some.map((seller) => seller.name).join('; ')}. ¿Cuál es?`,
  });
}

async function resolveMethod(db: Tx, actor: Actor, text: string | undefined): Promise<{ id: string; name: string }> {
  const active = { organizationId: actor.organizationId, isActive: true, isDeleted: false };
  const select = { id: true, name: true } satisfies Prisma.PaymentMethodSelect;
  if (!text?.trim()) {
    const cash = await db.paymentMethod.findFirst({
      where: { ...active, type: PaymentType.CASH },
      select,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    if (!cash) throw new RuleError('INVALID', NO_CASH_METHOD_MESSAGE);
    return cash;
  }
  const wanted = text.trim();
  const same = await db.paymentMethod.findMany({ where: { ...active, name: { equals: wanted, mode: 'insensitive' } }, select, take: 2 });
  const matches =
    same.length === 1
      ? same
      : await db.paymentMethod.findMany({
          where: { ...active, AND: containsAll('name', wanted) },
          select,
          orderBy: [{ name: 'asc' }, { id: 'asc' }],
          take: CANDIDATES + 1,
        });
  return pick(matches, {
    notFound: `No encontré el medio de pago «${wanted}»`,
    ambiguous: (some) => `Hay varios medios de pago parecidos a «${wanted}»: ${some.map((method) => method.name).join('; ')}. ¿Cuál es?`,
  });
}

export interface AssistantSaleRequest {
  items: { product: string; quantity: number; unitPrice?: number | undefined }[];
  customer?: string | undefined;
  seller?: string | undefined;
  credit?: boolean | undefined;
  dueDate?: string | undefined;
  payments?: { method?: string | undefined; amount: number }[] | undefined;
  notes?: string | undefined;
}

const shortageMap = (shortages: { productId: string; requested: number; available: number }[]) =>
  shortages.map(({ productId, requested, available }) => ({ productId, units: requested - available }));

export async function prepareSale(
  db: Db,
  actor: Actor,
  request: AssistantSaleRequest,
): Promise<Prepared<SaleOperation, SalePreview>> {
  const credit = request.credit === true;
  if (credit && !request.dueDate) throw new RuleError('INVALID', DUE_DATE_REQUIRED_MESSAGE);
  if (credit && !request.customer?.trim()) throw new RuleError('INVALID', CUSTOMER_REQUIRED_MESSAGE);
  const shift = await requireOpenShift(db, actor);

  return dryRun(db, async (tx) => {
    const resolved: { product: FoundProduct; quantity: number; unitPrice: number | undefined }[] = [];
    for (const item of request.items) {
      const product = await resolveProduct(tx, actor, item.product);
      if (
        actor.role === 'ADMIN' &&
        item.unitPrice !== undefined &&
        !product.salePrice.equals(toMoney(item.unitPrice))
      ) {
        throw new RuleError('FORBIDDEN', `${ADMIN_LIST_PRICE_MESSAGE} (${product.name}: ${pesos(product.salePrice.toNumber())})`);
      }
      const unitPrice = item.unitPrice === undefined ? undefined : money(item.unitPrice);
      const same = resolved.find((line) => line.product.id === product.id && line.unitPrice === unitPrice);
      if (same) same.quantity += item.quantity;
      else resolved.push({ product, quantity: item.quantity, unitPrice });
    }

    const seller = await resolveSeller(tx, actor, request.seller);
    const customer = request.customer?.trim() ? await resolveCustomer(tx, actor, request.customer) : null;

    const priceOf = (line: (typeof resolved)[number]) => line.unitPrice ?? line.product.salePrice.toNumber();
    const total = resolved.reduce((sum, line) => sum.plus(toMoney(priceOf(line)).times(line.quantity)), toMoney(0));
    const said = request.payments ?? (credit ? [] : [{ amount: total.toNumber() }]);
    const payments: { method: { id: string; name: string }; amount: number }[] = [];
    for (const payment of said) {
      payments.push({ method: await resolveMethod(tx, actor, payment.method), amount: money(payment.amount) });
    }

    const input: CreateSaleInput = {
      sellerId: seller.id,
      customerId: customer?.id ?? null,
      status: credit ? 'PENDING' : 'PAID',
      dueDate: credit && request.dueDate ? businessDayStart(request.dueDate) : null,
      notes: request.notes?.trim() || null,
      items: resolved.map((line) => ({ productId: line.product.id, quantity: line.quantity, unitPrice: priceOf(line) })),
      payments: payments.map((payment) => ({ paymentMethodId: payment.method.id, amount: payment.amount })),
    };
    const checked = await checkSale(tx, actor, input);
    const shortages = await stockShortages(tx, actor.organizationId, checked.lines);
    const nameOf = (productId: string) => resolved.find((line) => line.product.id === productId)?.product.name ?? '';

    const operation: SaleOperation = {
      kind: 'sale',
      sellerId: seller.id,
      customerId: customer?.id ?? null,
      credit,
      dueDate: credit ? (request.dueDate ?? null) : null,
      notes: input.notes ?? null,
      lines: checked.lines.map((line) => ({
        productId: line.productId,
        quantity: line.quantity,
        unitPrice: line.unitPrice.toNumber(),
        listPrice: line.listPrice.toNumber(),
      })),
      payments: input.payments.map((payment) => ({ paymentMethodId: payment.paymentMethodId, amount: payment.amount })),
      missing: shortageMap(shortages),
    };
    const warning = credit && customer ? await getCreditWarning(tx, actor, customer.id) : null;
    const outcome: SaleOutcome = shortages.length === 0 ? 'SALE' : actor.role === 'OWNER' ? 'APPROVE_SHORTAGE' : 'APPROVAL';
    return {
      operation,
      preview: {
        creditWarning: warning && (warning.overdue > 0 || warning.lost > 0) ? warning : null,
        store: shift.cashRegister.store.name,
        cashRegister: shift.cashRegister.name,
        seller: seller.name,
        customer: customer?.name ?? null,
        credit,
        dueDate: operation.dueDate,
        lines: checked.lines.map((line) => ({
          product: nameOf(line.productId),
          quantity: line.quantity,
          unitPrice: line.unitPrice.toNumber(),
          listPrice: line.listPrice.toNumber(),
          subtotal: line.subtotal.toNumber(),
        })),
        total: checked.total.toNumber(),
        payments: payments.map((payment) => ({ method: payment.method.name, amount: payment.amount })),
        paid: checked.paid.toNumber(),
        balance: checked.total.minus(checked.paid).toNumber(),
        outcome,
        shortages: shortages.map((shortage) => ({
          product: shortage.productName,
          requested: shortage.requested,
          available: shortage.available,
          missing: shortage.requested - shortage.available,
        })),
      },
    };
  });
}

export interface AssistantPaymentRequest {
  sale: string;
  store?: string | undefined;
  amount: number;
  method?: string | undefined;
  reference?: string | undefined;
}

export async function preparePayment(
  db: Db,
  actor: Actor,
  request: AssistantPaymentRequest,
): Promise<Prepared<PaymentOperation, PaymentPreview>> {
  await requireOpenShift(db, actor);
  return dryRun(db, async (tx) => {
    const wanted = request.sale.trim();
    const store = await findSalesStore(tx, actor, request.store, { otherStoreMessage: OTHER_STORE_NAMED_MESSAGE });
    const sales = await tx.sale.findMany({
      where: {
        organizationId: actor.organizationId,
        isDeleted: false,
        ...(store ? { storeId: store.id } : {}),
        ...(UUID.test(wanted) ? { id: wanted } : { saleNumber: { equals: wanted, mode: 'insensitive' } }),
      },
      select: { id: true, store: { select: { name: true, isActive: true } } },
    });
    const found = pick(sales, {
      notFound: `No encontré la venta «${wanted}»${store ? ` en ${store.name}` : ''}. Dime su número, como A-000123`,
      ambiguous: () => askStore(`La venta «${wanted}» existe`, storeLabels(sales.map((sale) => sale.store))),
    });
    const method = await resolveMethod(tx, actor, request.method);
    const before = await findSale(tx, actor, found.id);
    if (!before) throw new RuleError('NOT_FOUND', SALE_NOT_FOUND_MESSAGE);
    const amount = money(request.amount);
    const reference = request.reference?.trim() || null;
    await addSalePayment(tx, actor, found.id, { paymentMethodId: method.id, amount, reference });
    const after = await findSale(tx, actor, found.id);
    if (!after) throw new RuleError('NOT_FOUND', SALE_NOT_FOUND_MESSAGE);
    const customer = before.customer && `${before.customer.firstName} ${before.customer.lastName}`.trim();
    return {
      operation: { kind: 'payment', saleId: found.id, paymentMethodId: method.id, amount, reference },
      preview: {
        saleNumber: before.saleNumber,
        store: before.store.name,
        customer,
        method: method.name,
        amount,
        balanceBefore: before.balance.toNumber(),
        balanceAfter: after.balance.toNumber(),
      },
    };
  });
}

export interface AssistantOpeningRequest {
  cashRegister?: string | undefined;
  store?: string | undefined;
  base: number;
}

export async function prepareOpening(
  db: Db,
  actor: Actor,
  request: AssistantOpeningRequest,
): Promise<Prepared<OpeningOperation, OpeningPreview>> {
  const store = await findSalesStore(db, actor, request.store, {
    otherStoreMessage: OTHER_STORE_NAMED_MESSAGE,
    onlyActive: true,
  });
  const options = await getShiftOptions(db, actor, { storeId: store?.id });
  const names = (list: typeof options) => list.map((option) => `${option.name} (${option.store.name})`).join('; ');
  const wanted = request.cashRegister?.trim();
  let register: (typeof options)[number];
  if (wanted) {
    const byId = options.filter((option) => option.id === wanted);
    const matches = byId.length > 0 ? byId : matchByName(options, wanted);
    const stores = sortedStores(matches.map((option) => option.store.name));
    const repeated = new Set(matches.map((option) => foldName(option.name))).size === 1;
    if (repeated && stores.length > 1) {
      throw new RuleError('INVALID', askStore(`La caja «${wanted}» está`, stores.join(', ')));
    }
    register = pick(matches, {
      notFound: `No encontré la caja «${wanted}». Cajas: ${names(options) || 'ninguna'}`,
      ambiguous: (some) => `Hay varias cajas parecidas a «${wanted}»: ${names(some)}. ¿Cuál es?`,
    });
  } else {
    const free = options.filter((option) => !option.openShift);
    register = pick(free, {
      notFound: NO_FREE_REGISTER_MESSAGE,
      ambiguous: () => `¿En qué caja abro el turno? Cajas libres: ${names(free)}`,
    });
  }

  const base = money(request.base);
  const shift = await dryRun(db, (tx) => openShift(tx, actor, { cashRegisterId: register.id, base }));
  return {
    operation: { kind: 'opening', cashRegisterId: register.id, base },
    preview: {
      cashRegister: shift.cashRegister.name,
      store: shift.cashRegister.store.name,
      base,
      lastCountedCash: shift.proposedBase?.toNumber() ?? null,
      difference: shift.baseDifference?.toNumber() ?? null,
    },
  };
}

export interface AssistantMovementRequest {
  type: 'DEPOSIT' | 'WITHDRAWAL';
  amount: number;
  reason: string;
}

export async function prepareMovement(
  db: Db,
  actor: Actor,
  request: AssistantMovementRequest,
): Promise<Prepared<MovementOperation, MovementPreview>> {
  const shift = await requireOpenShift(db, actor);
  const reason = request.reason.trim();
  if (!reason) throw new RuleError('INVALID', 'Dime el motivo');
  const amount = money(request.amount);
  await dryRun(db, (tx) => recordShiftMovement(tx, actor, shift.id, { type: request.type, amount, reason }));
  return {
    operation: { kind: 'movement', shiftId: shift.id, type: request.type, amount, reason },
    preview: {
      type: request.type,
      amount,
      reason,
      cashRegister: shift.cashRegister.name,
      store: shift.cashRegister.store.name,
    },
  };
}

export interface AssistantDecisionRequest {
  pendingSale: string;
  decision: 'APPROVE' | 'REJECT';
}

async function requireDecidable(db: Tx, actor: Actor, id: string): Promise<PendingSaleRecord> {
  if (actor.role !== 'OWNER') throw new RuleError('FORBIDDEN', ONLY_OWNER_DECIDES_MESSAGE);
  const pending = UUID.test(id) ? await findPendingSale(db, actor, id) : null;
  if (!pending) throw new RuleError('NOT_FOUND', PENDING_SALE_NOT_FOUND_MESSAGE);
  return pending;
}

export async function prepareDecision(
  db: Db,
  actor: Actor,
  { pendingSale, decision }: AssistantDecisionRequest,
): Promise<Prepared<DecisionOperation, DecisionPreview>> {
  return dryRun(db, async (tx) => {
    const pending = await requireDecidable(tx, actor, pendingSale.trim());
    if (decision === 'APPROVE') await approvePendingSale(tx, actor, pending.id);
    else await rejectPendingSale(tx, actor, pending.id);

    const shortages = decision === 'APPROVE' ? pending.shortages : [];
    return {
      operation: { kind: 'decision', pendingSaleId: pending.id, decision, missing: shortageMap(shortages) },
      preview: {
        decision,
        pendingSaleId: pending.id,
        requestedBy: pending.requestedBy.name,
        store: pending.store.name,
        seller: pending.seller.name,
        customer: pending.customer && `${pending.customer.firstName} ${pending.customer.lastName}`.trim(),
        credit: pending.saleStatus !== 'PAID',
        dueDate: pending.dueDate ? businessDayKey(pending.dueDate) : null,
        lines: pending.items.map((item) => ({
          product: item.product.name,
          quantity: item.quantity,
          unitPrice: item.unitPrice.toNumber(),
        })),
        total: pending.total.toNumber(),
        payments: pending.payments.map((payment) => ({
          method: payment.paymentMethod.name,
          amount: payment.amount.toNumber(),
        })),
        shortages: shortages.map((shortage) => ({
          product: shortage.productName,
          requested: shortage.requested,
          available: shortage.available,
          missing: shortage.requested - shortage.available,
        })),
      },
    };
  });
}

export interface AssistantReceiptRequest {
  purchase: string;
}

async function requireReceivable(db: Tx, actor: Actor, id: string) {
  if (actor.role !== 'OWNER') throw new RuleError('FORBIDDEN', RECEIVE_OWNER_ONLY_MESSAGE);
  const purchase = UUID.test(id) ? await findPurchase(db, actor, id) : null;
  if (!purchase) throw new RuleError('NOT_FOUND', PURCHASE_NOT_FOUND_MESSAGE);
  return purchase;
}

export async function prepareReceipt(
  db: Db,
  actor: Actor,
  { purchase: id }: AssistantReceiptRequest,
): Promise<Prepared<ReceiptOperation, ReceiptPreview>> {
  return dryRun(db, async (tx) => {
    const purchase = await requireReceivable(tx, actor, id.trim());
    const { paid, balance } = purchasePayable(await receivePurchase(tx, actor, purchase.id));
    return {
      operation: { kind: 'receipt', purchaseId: purchase.id },
      preview: {
        purchaseId: purchase.id,
        purchaseNumber: purchase.purchaseNumber,
        supplier: purchase.supplier.name,
        total: purchase.total.toNumber(),
        paid,
        balance,
        items: purchase.purchaseItems.map((item) => ({
          product: item.product.name,
          quantity: item.quantity,
          unitCost: item.unitPrice.toNumber(),
          subtotal: item.subtotal.toNumber(),
        })),
      },
    };
  });
}

async function confirmReceipt(tx: Tx, actor: AssistantActor, operation: ReceiptOperation): Promise<ConfirmedOperation> {
  await requireReceivable(tx, actor, operation.purchaseId);
  const received = await receivePurchase(tx, actor, operation.purchaseId);
  const payable = purchasePayable(received);
  return {
    kind: 'received',
    purchaseId: received.id,
    purchaseNumber: received.purchaseNumber,
    supplier: received.supplier.name,
    total: received.total.toNumber(),
    paid: payable.paid,
    balance: payable.balance,
    items: received.purchaseItems.map((item) => ({ product: item.product.name, quantity: item.quantity })),
    belowCost: received.belowCost.map((item) => ({
      productId: item.id,
      product: item.name,
      previousCost: item.previousCost,
      costPrice: item.costPrice,
      salePrice: item.salePrice,
      lossPerUnit: item.lossPerUnit,
      alreadyBelowCost: item.alreadyBelowCost,
    })),
  };
}

export type AssistantActor = Actor & { channel: AssistantChannel };

async function assertSaleUnchanged(tx: Tx, actor: Actor, operation: SaleOperation): Promise<void> {
  const products = await tx.product.findMany({
    where: { id: { in: operation.lines.map((line) => line.productId) }, organizationId: actor.organizationId },
    select: { id: true, name: true, salePrice: true },
  });
  for (const line of operation.lines) {
    const product = products.find((one) => one.id === line.productId);
    if (product && !product.salePrice.equals(toMoney(line.listPrice))) {
      throw new RuleError('CONFLICT', priceChangedSincePreviewMessage(product.name, line.listPrice, product.salePrice.toNumber()));
    }
  }
  const now = shortageMap(await stockShortages(tx, actor.organizationId, operation.lines));
  assertSameShortages(now, operation.missing, (id) => products.find((product) => product.id === id)?.name);
}

function assertSameShortages(
  now: { productId: string; units: number }[],
  before: { productId: string; units: number }[],
  nameOf: (productId: string) => string | undefined,
): void {
  const key = (list: { productId: string; units: number }[]) =>
    list
      .map((item) => `${item.productId}:${item.units}`)
      .sort()
      .join(',');
  if (key(now) !== key(before)) {
    const changed = [...now, ...before].find(
      (item) => !before.some((other) => other.productId === item.productId && other.units === item.units) ||
        !now.some((other) => other.productId === item.productId && other.units === item.units),
    );
    const name = (changed && nameOf(changed.productId)) ?? 'un producto';
    throw new RuleError('CONFLICT', stockChangedSincePreviewMessage(name));
  }
}

async function confirmSale(tx: Tx, actor: AssistantActor, operation: SaleOperation): Promise<ConfirmedOperation> {
  await assertSaleUnchanged(tx, actor, operation);
  const names = new Map(
    (
      await tx.product.findMany({
        where: { id: { in: operation.lines.map((line) => line.productId) }, organizationId: actor.organizationId },
        select: { id: true, name: true },
      })
    ).map((product) => [product.id, product.name]),
  );
  const input: CreateSaleInput = {
    sellerId: operation.sellerId,
    customerId: operation.customerId,
    status: operation.credit ? 'PENDING' : 'PAID',
    dueDate: operation.dueDate ? businessDayStart(operation.dueDate) : null,
    notes: operation.notes,
    items: operation.lines.map((line) => ({ productId: line.productId, quantity: line.quantity, unitPrice: line.unitPrice })),
    payments: operation.payments,
  };

  if (operation.missing.length > 0 && actor.role === 'ADMIN') {
    const pending = await requestSaleApproval(tx, actor, input);
    const total = operation.lines.reduce((sum, line) => sum.plus(toMoney(line.unitPrice).times(line.quantity)), toMoney(0));
    return {
      kind: 'approval',
      pendingSaleId: pending.id,
      total: total.toNumber(),
      shortages: operation.missing.map((item) => ({ product: names.get(item.productId) ?? '', missing: item.units })),
    };
  }

  const created =
    operation.missing.length > 0
      ? await createSaleApprovingShortages(tx, actor, input)
      : { ...(await createSale(tx, actor, input)), entries: [] };
  const sale = await findSale(tx, actor, created.id);
  if (!sale) throw new RuleError('NOT_FOUND', SALE_NOT_FOUND_MESSAGE);
  return {
    kind: 'sale',
    saleId: sale.id,
    saleNumber: sale.saleNumber,
    store: sale.store.name,
    total: sale.total.toNumber(),
    paid: sale.paid.toNumber(),
    balance: sale.balance.toNumber(),
    credit: operation.credit,
    dueDate: sale.dueDate ? businessDayKey(sale.dueDate) : null,
    entries: created.entries.map((entry) => ({ product: names.get(entry.productId) ?? '', units: entry.quantity })),
  };
}

async function confirmDecision(
  tx: Tx,
  actor: AssistantActor,
  operation: DecisionOperation,
): Promise<ConfirmedOperation> {
  const pending = await requireDecidable(tx, actor, operation.pendingSaleId);
  const summary = {
    pendingSaleId: pending.id,
    store: pending.store.name,
    requestedBy: pending.requestedBy.name,
  };
  if (operation.decision === 'REJECT') {
    await rejectPendingSale(tx, actor, pending.id);
    return { kind: 'rejected', ...summary, total: pending.total.toNumber() };
  }

  const nameOf = (productId: string) => pending.items.find((item) => item.productId === productId)?.product.name;
  if (pending.status === 'PENDING') assertSameShortages(shortageMap(pending.shortages), operation.missing, nameOf);
  const { saleId, entries } = await approvePendingSale(tx, actor, pending.id);
  const sale = await findSale(tx, actor, saleId);
  if (!sale) throw new RuleError('NOT_FOUND', SALE_NOT_FOUND_MESSAGE);
  return {
    kind: 'approved',
    ...summary,
    saleId,
    saleNumber: sale.saleNumber,
    total: sale.total.toNumber(),
    paid: sale.paid.toNumber(),
    balance: sale.balance.toNumber(),
    credit: pending.saleStatus !== 'PAID',
    dueDate: sale.dueDate ? businessDayKey(sale.dueDate) : null,
    entries: entries.map((entry) => ({ product: nameOf(entry.productId) ?? '', units: entry.quantity })),
  };
}

export async function confirmAssistantOperation(
  tx: Tx,
  actor: AssistantActor,
  operation: AssistantOperation,
): Promise<ConfirmedOperation> {
  switch (operation.kind) {
    case 'sale':
      return confirmSale(tx, actor, operation);
    case 'decision':
      return confirmDecision(tx, actor, operation);
    case 'receipt':
      return confirmReceipt(tx, actor, operation);
    case 'payment': {
      const payment = await addSalePayment(tx, actor, operation.saleId, {
        paymentMethodId: operation.paymentMethodId,
        amount: operation.amount,
        reference: operation.reference,
      });
      const sale = await findSale(tx, actor, operation.saleId);
      if (!sale) throw new RuleError('NOT_FOUND', SALE_NOT_FOUND_MESSAGE);
      const method = sale.salePayments.find((one) => one.id === payment.id)?.paymentMethod.name ?? '';
      return {
        kind: 'payment',
        saleId: sale.id,
        saleNumber: sale.saleNumber,
        amount: operation.amount,
        balance: sale.balance.toNumber(),
        method,
      };
    }
    case 'opening': {
      const shift = await openShift(tx, actor, { cashRegisterId: operation.cashRegisterId, base: operation.base });
      return {
        kind: 'opening',
        shiftId: shift.id,
        cashRegister: shift.cashRegister.name,
        store: shift.cashRegister.store.name,
        base: operation.base,
      };
    }
    case 'movement': {
      const movement = await recordShiftMovement(tx, actor, operation.shiftId, {
        type: operation.type,
        amount: operation.amount,
        reason: operation.reason,
      });
      const shift = await tx.cashShift.findFirstOrThrow({
        where: { id: operation.shiftId, organizationId: actor.organizationId },
        select: { cashRegister: { select: { name: true } } },
      });
      return {
        kind: 'movement',
        movementId: movement.id,
        type: operation.type,
        amount: operation.amount,
        reason: operation.reason,
        cashRegister: shift.cashRegister.name,
      };
    }
  }
}
