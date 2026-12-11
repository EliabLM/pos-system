import { CashShiftStatus, PaymentType, type Prisma, type PrismaClient } from '../../generated/prisma/client.js';
import type { Actor, AssistantChannel } from '../../domain/actor.js';
import { businessDayKey, businessDayStart } from '../../domain/business-day.js';
import { RuleError } from '../../domain/errors.js';
import { audit } from './audit.js';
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
import { addSalePayment } from './sale-payments.js';
import { findSale, SALE_NOT_FOUND_MESSAGE } from './sale-queries.js';
import { checkSale, createSale, DUE_DATE_REQUIRED_MESSAGE, type CreateSaleInput } from './sales.js';
import { recordShiftMovement } from './shift-movements.js';
import { findCurrentShift, getShiftOptions, openShift, SHIFT_IN_CLOSING_MESSAGE, toMoney, type ShiftWithRelations } from './shifts.js';
import { stockShortages } from './stock.js';

/**
 * What an assistant (GLOSSARY.md) writes for a person, in two steps (#334, ADR
 * 0004): it prepares the operation and shows the summary; only when the person
 * confirms is it recorded. The rules are the core's own use cases:
 *
 * - `prepare*` turns what the person said into a normalized operation (ids,
 *   prices, the stock that was missing) and validates it with the use case
 *   without leaving anything written: a sale is checked with `checkSale`, which
 *   only reads; an abono, an opening, a retiro or ingreso and the OWNER's
 *   decision on a venta pendiente de aprobación (#335) run their use case inside
 *   a transaction that is rolled back (`dryRun`).
 * - `confirmAssistantOperation` records that operation, inside the entry's
 *   idempotent transaction. Before a sale it reads prices and stock again, and
 *   before an approval, the stock: if either changed against the preview, it
 *   records nothing and asks to prepare again.
 *
 * Defaults of a sale: the person's own seller, the store and caja of their open
 * shift and cash for the whole total; a venta a crédito needs its due date. The
 * OWNER may change a line's price (audited); the ADMIN sells at the list price.
 */
export const NO_SHIFT_FOR_ASSISTANT_MESSAGE =
  'No tienes un turno abierto. Primero abre uno: dime en qué caja y con qué base, y lo preparo con preparar_apertura';
export const ADMIN_LIST_PRICE_MESSAGE =
  'Solo el propietario cambia el precio de venta: el administrador vende a precio de lista';
export const NO_OWN_SELLER_MESSAGE = 'No tienes un vendedor propio activo. Dime a nombre de qué vendedor va la venta';
export const NO_CASH_METHOD_MESSAGE = 'No hay un medio de pago en efectivo activo. Dime con qué pagó el cliente';
export const NO_FREE_REGISTER_MESSAGE = 'No hay cajas libres donde abrir un turno';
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
/** How many candidates an ambiguous name shows (#331: up to 3, with price and stock). */
const CANDIDATES = 3;

type Db = PrismaClient;
type Tx = Prisma.TransactionClient;

// ---------------------------------------------------------------------------
// Operations: what the confirmation key carries, normalized and plain JSON.
// ---------------------------------------------------------------------------

export interface SaleOperation {
  kind: 'sale';
  sellerId: string;
  customerId: string | null;
  credit: boolean;
  /** `AAAA-MM-DD`; only a venta a crédito. */
  dueDate: string | null;
  notes: string | null;
  /** In product order, with the list price of the preview. */
  lines: { productId: string; quantity: number; unitPrice: number; listPrice: number }[];
  payments: { paymentMethodId: string; amount: number }[];
  /** Units the stock did not cover at the preview, by product. */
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

/** The OWNER approves or rejects a venta pendiente de aprobación (#335). */
export interface DecisionOperation {
  kind: 'decision';
  pendingSaleId: string;
  decision: 'APPROVE' | 'REJECT';
  /** Units the stock did not cover at the preview of an approval, by product. */
  missing: { productId: string; units: number }[];
}

export type AssistantOperation =
  | SaleOperation
  | PaymentOperation
  | OpeningOperation
  | MovementOperation
  | DecisionOperation;

// ---------------------------------------------------------------------------
// Previews: what the person reads before confirming.
// ---------------------------------------------------------------------------

/** `SALE` is recorded; `APPROVAL` waits for the owner (ADMIN short of stock); `APPROVE_SHORTAGE` is the OWNER's sale with its Entrada automática. */
export type SaleOutcome = 'SALE' | 'APPROVAL' | 'APPROVE_SHORTAGE';

export interface SalePreview {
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
  /** What stays as saldo por cobrar (a crédito). */
  balance: number;
  outcome: SaleOutcome;
  /** What the stock does not cover: the units of the Entrada automática, or why it waits for approval. */
  shortages: { product: string; requested: number; available: number; missing: number }[];
}

export interface PaymentPreview {
  saleNumber: string;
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
  /** What was counted at the caja's last close: a reference, never the base. */
  lastCountedCash: number | null;
  /** Base minus that count. */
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
  /** What was proposed: approving records them as collected. */
  payments: { method: string; amount: number }[];
  /** What the stock does not cover now: the units of the Entrada automática if it is approved. */
  shortages: SalePreview['shortages'];
}

export interface Prepared<Operation extends AssistantOperation, Preview> {
  operation: Operation;
  preview: Preview;
}

// ---------------------------------------------------------------------------
// Results: what was recorded. Plain JSON: an idempotent replay returns it as is.
// ---------------------------------------------------------------------------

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
      /** Units of the Entrada automática por venta sin stock, by product (OWNER short of stock). */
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
      /** Units of the Entrada automática por venta sin stock, as recorded. */
      entries: { product: string; units: number }[];
    }
  | { kind: 'rejected'; pendingSaleId: string; store: string; requestedBy: string; total: number };

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * A preview takes the locks of the write it checks. It waits little for them and
 * holds them little: whoever is selling or closing the shift goes first, and the
 * person can ask again.
 */
const DRY_RUN_LOCK_TIMEOUT = '2s';
const DRY_RUN_LIMITS = { maxWait: 2_000, timeout: 4_000 };

/** PostgreSQL gave up waiting for a lock (55P03), or Prisma for the transaction (P2028). */
const timedOut = (error: unknown) =>
  error instanceof Error &&
  (('code' in error && error.code === 'P2028') || /55P03|lock timeout/i.test(error.message));

/**
 * Runs a use case inside a transaction and rolls it back: the rules say yes or
 * no (a `RuleError` comes out as is) and nothing stays written.
 */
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

/** Up to three of several matches, or the one that matches, or none. */
function pick<T>(matches: T[], { notFound, ambiguous }: { notFound: string; ambiguous: (some: T[]) => string }): T {
  const [first] = matches;
  if (!first) throw new RuleError('NOT_FOUND', notFound);
  if (matches.length > 1) throw new RuleError('INVALID', ambiguous(matches.slice(0, CANDIDATES)));
  return first;
}

const words = (text: string) => text.trim().split(/\s+/).filter(Boolean);
const containsAll = (field: string, text: string) =>
  words(text).map((word) => ({ [field]: { contains: word, mode: 'insensitive' as const } }));

/** The open shift of the actor, the one an assistant sells, collects and moves cash in. */
async function requireOpenShift(db: Pick<Db, 'cashShift'>, actor: Actor): Promise<ShiftWithRelations> {
  const shift = await findCurrentShift(db, actor);
  if (!shift) throw new RuleError('CONFLICT', NO_SHIFT_FOR_ASSISTANT_MESSAGE);
  if (shift.status === CashShiftStatus.CLOSING) throw new RuleError('CONFLICT', SHIFT_IN_CLOSING_MESSAGE);
  return shift;
}

const productSelect = { id: true, name: true, salePrice: true, currentStock: true } satisfies Prisma.ProductSelect;
type FoundProduct = Prisma.ProductGetPayload<{ select: typeof productSelect }>;

/** A product to sell by id, SKU, barcode or name. Never a guess: several matches ask which one. */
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

/** A customer by id, document, phone or name. */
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

/** The seller of the sale: the person's own, or the active one they name. */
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

/** A payment method by name; without one, cash. «Crédito» is left to the use case, which explains it. */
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

// ---------------------------------------------------------------------------
// Prepare
// ---------------------------------------------------------------------------

export interface AssistantSaleRequest {
  /** Each product by id, SKU, barcode or name. `unitPrice` only for the OWNER. */
  items: { product: string; quantity: number; unitPrice?: number | undefined }[];
  /** Id, document, phone or name. */
  customer?: string | undefined;
  /** Name of another active seller; without it, the person's own. */
  seller?: string | undefined;
  /** A venta a crédito: needs `dueDate`; `payments` are its first payment. */
  credit?: boolean | undefined;
  dueDate?: string | undefined;
  /** Without them, the whole total in cash (nothing for a venta a crédito). Without `method`, cash. */
  payments?: { method?: string | undefined; amount: number }[] | undefined;
  notes?: string | undefined;
}

const shortageMap = (shortages: { productId: string; requested: number; available: number }[]) =>
  shortages.map(({ productId, requested, available }) => ({ productId, units: requested - available }));

/** A sale as the person said it, validated and summarized. Writes nothing: `checkSale` only reads. */
export async function prepareSale(
  db: Db,
  actor: Actor,
  request: AssistantSaleRequest,
): Promise<Prepared<SaleOperation, SalePreview>> {
  const credit = request.credit === true;
  if (credit && !request.dueDate) throw new RuleError('INVALID', DUE_DATE_REQUIRED_MESSAGE);
  const shift = await requireOpenShift(db, actor);

  return dryRun(db, async (tx) => {
    // The same product said twice is one line.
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
    const outcome: SaleOutcome = shortages.length === 0 ? 'SALE' : actor.role === 'OWNER' ? 'APPROVE_SHORTAGE' : 'APPROVAL';
    return {
      operation,
      preview: {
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
  /** The sale's number (`A-000123`) or id. */
  sale: string;
  amount: number;
  /** Without it, cash. */
  method?: string | undefined;
  reference?: string | undefined;
}

/** An abono to a sale, validated by `addSalePayment` in a transaction that is rolled back. */
export async function preparePayment(
  db: Db,
  actor: Actor,
  request: AssistantPaymentRequest,
): Promise<Prepared<PaymentOperation, PaymentPreview>> {
  await requireOpenShift(db, actor);
  return dryRun(db, async (tx) => {
    const wanted = request.sale.trim();
    const sales = await tx.sale.findMany({
      where: {
        organizationId: actor.organizationId,
        isDeleted: false,
        ...(UUID.test(wanted) ? { id: wanted } : { saleNumber: { equals: wanted, mode: 'insensitive' } }),
      },
      select: { id: true },
      take: 2,
    });
    const found = pick(sales, {
      notFound: `No encontré la venta «${wanted}». Dime su número, como A-000123`,
      ambiguous: () => `Hay más de una venta con el número «${wanted}». Dime de qué tienda es`,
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
  /** Name or id of the caja; without it, the only free one. */
  cashRegister?: string | undefined;
  /** What the person counted. */
  base: number;
}

/** A shift opening, validated by `openShift` in a transaction that is rolled back. */
export async function prepareOpening(
  db: Db,
  actor: Actor,
  request: AssistantOpeningRequest,
): Promise<Prepared<OpeningOperation, OpeningPreview>> {
  const options = await getShiftOptions(db, actor);
  const names = (list: typeof options) => list.map((option) => `${option.name} (${option.store.name})`).join('; ');
  const wanted = request.cashRegister?.trim();
  let register: (typeof options)[number];
  if (wanted) {
    const same = options.filter(
      (option) => option.id === wanted || option.name.toLocaleLowerCase('es') === wanted.toLocaleLowerCase('es'),
    );
    const matches = same.length > 0 ? same : options.filter((option) => option.name.toLocaleLowerCase('es').includes(wanted.toLocaleLowerCase('es')));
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

/** A retiro or ingreso of the person's open shift, validated by `recordShiftMovement` and rolled back. */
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
  /** Id of the venta pendiente, as `ventas_por_aprobar` gives it. */
  pendingSale: string;
  decision: 'APPROVE' | 'REJECT';
}

/** Only the OWNER decides, over a venta pendiente of its organization. */
async function requireDecidable(db: Tx, actor: Actor, id: string): Promise<PendingSaleRecord> {
  if (actor.role !== 'OWNER') throw new RuleError('FORBIDDEN', ONLY_OWNER_DECIDES_MESSAGE);
  const pending = UUID.test(id) ? await findPendingSale(db, actor, id) : null;
  if (!pending) throw new RuleError('NOT_FOUND', PENDING_SALE_NOT_FOUND_MESSAGE);
  return pending;
}

/** An approval or a rejection, validated by its use case in a transaction that is rolled back. */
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

// ---------------------------------------------------------------------------
// Confirm
// ---------------------------------------------------------------------------

/** An actor that acts through an assistant: its audit rows carry the channel. */
export type AssistantActor = Actor & { channel: AssistantChannel };

/** Prices and stock as the preview saw them, or a rule that asks to prepare again. */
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

/** The stock is missing what it was missing at the preview, or a rule that asks to prepare again. */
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

  // The entries are the ones recorded: the stock may have moved since the check.
  const created =
    operation.missing.length > 0
      ? await createSaleApprovingShortages(tx, actor, input)
      : { ...(await createSale(tx, actor, input)), entries: [] };
  const sale = await findSale(tx, actor, created.id);
  if (!sale) throw new RuleError('NOT_FOUND', SALE_NOT_FOUND_MESSAGE);
  await audit(tx, actor, 'assistant.sale_created', {
    targetType: 'sale',
    targetId: sale.id,
    storeId: sale.storeId,
    newValues: { saleNumber: sale.saleNumber, total: sale.total.toNumber(), status: sale.status },
  });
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

/**
 * The OWNER's decision. Its audit row (`sale.approval_approved` or
 * `_rejected`) is the use case's and carries the assistant's channel.
 */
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
  // One already decided has no shortages to compare: the use case says why not.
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

/**
 * Records a prepared operation, inside the entry's idempotent transaction, with
 * the use case of the core: every rule is checked again. Its audit rows carry
 * the assistant's channel.
 */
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
    case 'payment': {
      const payment = await addSalePayment(tx, actor, operation.saleId, {
        paymentMethodId: operation.paymentMethodId,
        amount: operation.amount,
        reference: operation.reference,
      });
      const sale = await findSale(tx, actor, operation.saleId);
      if (!sale) throw new RuleError('NOT_FOUND', SALE_NOT_FOUND_MESSAGE);
      const method = sale.salePayments.find((one) => one.id === payment.id)?.paymentMethod.name ?? '';
      await audit(tx, actor, 'assistant.payment_added', {
        targetType: 'sale_payment',
        targetId: payment.id,
        storeId: sale.storeId,
        newValues: { saleNumber: sale.saleNumber, amount: operation.amount, balance: sale.balance.toNumber() },
      });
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
      await audit(tx, actor, 'assistant.shift_opened', {
        targetType: 'cash_shift',
        targetId: shift.id,
        storeId: shift.cashRegister.store.id,
        newValues: { cashRegister: shift.cashRegister.name, base: operation.base },
      });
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
        select: { cashRegister: { select: { name: true, storeId: true } } },
      });
      await audit(tx, actor, 'assistant.cash_movement_recorded', {
        targetType: 'cash_movement',
        targetId: movement.id,
        storeId: shift.cashRegister.storeId,
        newValues: { type: operation.type, amount: operation.amount, reason: operation.reason },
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
