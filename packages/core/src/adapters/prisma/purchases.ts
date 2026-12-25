import type { Prisma, PrismaClient, PurchaseKind, PurchaseStatus } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { lossPerUnit } from '../../domain/below-cost.js';
import { averageCostChanges, type CostChange } from '../../domain/average-cost.js';
import { businessDayBounds, businessDayKey, businessDayStart } from '../../domain/business-day.js';
import { RuleError } from '../../domain/errors.js';
import { assertOwner } from '../../domain/owner-only.js';
import { paidCentsOf, purchasePayable, type PurchasePaymentStatus } from '../../domain/purchase-payable.js';
import { decodeCursor, encodeCursor, InvalidCursorError, type Page, type PageRequest } from '../../domain/pagination.js';
import { audit } from './audit.js';
import { auditCreated, rowValues } from './bitacora.js';
import { findBelowCostProducts, type BelowCostProduct } from './products.js';
import { lockProducts, recordStockLines } from './stock.js';
import { setPurchasePaymentPlan, type NewPaymentPlan } from './payment-plans.js';
import { liveDiscounts } from './supplier-discounts.js';
import { HAS_PAYMENTS_CANCEL_MESSAGE, livePayments, recordPurchasePayment } from './supplier-payments.js';
import { receiptsOfPayments, type PaymentReceiptRef } from './payment-receipts.js';

export const PURCHASE_NOT_FOUND_MESSAGE = 'Compra no encontrada';
export const SUPPLIER_MISSING_MESSAGE = 'El proveedor especificado no existe';
export const PRODUCTS_MISSING_MESSAGE = 'Uno o más productos no existen o están inactivos';
export const RECEIVED_CANCEL_MESSAGE =
  'No se puede cancelar una compra recibida: su mercancía ya entró al inventario. Para deshacerla, registra una Salida o un Ajuste de stock';
export const ALREADY_CANCELLED_MESSAGE = 'La compra ya está cancelada';
export const ALREADY_RECEIVED_MESSAGE = 'La compra ya fue recibida';
export const CANCELLED_RECEIVE_MESSAGE = 'No se puede recibir una compra cancelada';
export const ADVANCES_COVER_MESSAGE = 'Los anticipos ya cubren el total de la compra: no queda nada por pagar';
export const OPENING_BALANCE_CANCEL_MESSAGE = 'Un saldo inicial no se cancela: si no tiene pagos, bórralo';
export const TOTAL_TOO_LARGE_MESSAGE = 'El total de la compra no puede pasar de 9.999.999.999,99';
const MAX_TOTAL_CENTS = 999_999_999_999;

const deletedProductsMessage = (names: string[]) =>
  `No se puede recibir la compra porque ${
    names.length === 1 ? 'este producto fue eliminado' : 'estos productos fueron eliminados'
  }: ${names.join(', ')}`;

const notFound = () => new RuleError('NOT_FOUND', PURCHASE_NOT_FOUND_MESSAGE);

export const purchaseInclude = {
  supplier: true,
  purchaseItems: {
    where: { isDeleted: false },
    include: { product: { include: { brand: true, category: true, unitMeasure: true } } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  },
  _count: { select: { purchaseItems: true } },
  payments: livePayments,
  discounts: liveDiscounts,
} satisfies Prisma.PurchaseInclude;

type PurchaseRow = Prisma.PurchaseGetPayload<{ include: typeof purchaseInclude }>;

export type PurchasePaymentWithReceipts = PurchaseRow['payments'][number] & { receipts: PaymentReceiptRef[] };

export type PurchaseWithRelations = Omit<PurchaseRow, 'payments'> & { payments: PurchasePaymentWithReceipts[] };

export interface ReceivedBelowCostProduct extends BelowCostProduct {
  previousCost: number;
  alreadyBelowCost: boolean;
}

export type ReceivedPurchase = PurchaseWithRelations & { belowCost: ReceivedBelowCostProduct[] };

export interface PurchaseItemInput {
  productId: string;
  quantity: number;
  unitPrice: number;
}

export interface NewPurchase {
  supplierId: string;
  purchaseDate?: Date | undefined;
  notes?: string | null | undefined;
  items: PurchaseItemInput[];
}

export interface ReceiptPayment {
  paymentMethodId: string;
  amount?: number | undefined;
}

export interface ReceiptPaymentTerms {
  payment?: ReceiptPayment | undefined;
  plan?: NewPaymentPlan | undefined;
}

const cents = (amount: number) => Math.round(amount * 100);
const fromCents = (value: number) => value / 100;

export async function nextPurchaseNumber(
  tx: Prisma.TransactionClient,
  organizationId: string,
  series: 'COMP' | 'SALDO' = 'COMP',
): Promise<{ purchaseNumber: string; createdAt: Date }> {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${organizationId}::text, 0))::text`;

  const createdAt = new Date();
  const day = businessDayKey(createdAt).replace(/-/g, '');
  const prefix = `${series}-${day}-`;
  const pattern = `^${series}-${day}-[0-9]{4,}$`;
  const [row] = await tx.$queryRaw<{ ordinal: { toString(): string } }[]>`
    SELECT COALESCE(MAX(SUBSTRING(purchase_number FROM ${prefix.length + 1}::integer)::numeric), 0) AS ordinal
    FROM purchases
    WHERE organization_id = ${organizationId}::uuid
      AND purchase_number ~ ${pattern}
  `;
  const next = BigInt(row?.ordinal.toString() ?? '0') + BigInt(1);
  return { purchaseNumber: `${prefix}${String(next).padStart(4, '0')}`, createdAt };
}

export async function createPurchase(
  tx: Prisma.TransactionClient,
  actor: Actor,
  input: NewPurchase,
): Promise<PurchaseWithRelations> {
  assertOwner(actor);
  const { organizationId } = actor;
  if (input.items.length === 0) throw new RuleError('INVALID', 'La compra debe tener al menos un artículo');
  for (const item of input.items) {
    if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
      throw new RuleError('INVALID', 'La cantidad debe ser mayor a 0');
    }
    if (item.unitPrice < 0) throw new RuleError('INVALID', 'El costo no puede ser negativo');
  }

  const supplier = await tx.supplier.findFirst({
    where: { id: input.supplierId, organizationId, isDeleted: false },
    select: { id: true },
  });
  if (!supplier) throw new RuleError('INVALID', SUPPLIER_MISSING_MESSAGE);

  const productIds = [...new Set(input.items.map((item) => item.productId))];
  const products = await tx.product.count({
    where: { id: { in: productIds }, organizationId, isDeleted: false, isActive: true },
  });
  if (products !== productIds.length) throw new RuleError('INVALID', PRODUCTS_MISSING_MESSAGE);

  const lines = input.items
    .map((item, position) => ({ ...item, position, subtotal: item.quantity * cents(item.unitPrice) }))
    .sort((a, b) => a.productId.localeCompare(b.productId));
  const total = lines.reduce((sum, line) => sum + line.subtotal, 0);
  if (total > MAX_TOTAL_CENTS) throw new RuleError('INVALID', TOTAL_TOO_LARGE_MESSAGE);

  const { purchaseNumber, createdAt } = await nextPurchaseNumber(tx, organizationId);
  const purchase = await tx.purchase.create({
    data: {
      organizationId,
      supplierId: input.supplierId,
      purchaseNumber,
      createdAt,
      status: 'PENDING',
      total: total / 100,
      notes: input.notes?.trim() || null,
      ...(input.purchaseDate ? { purchaseDate: input.purchaseDate } : {}),
    },
  });
  await tx.purchaseItem.createMany({
    data: lines.map((line) => ({
      createdAt: new Date(createdAt.getTime() + line.position),
      purchaseId: purchase.id,
      productId: line.productId,
      quantity: line.quantity,
      unitPrice: cents(line.unitPrice) / 100,
      subtotal: line.subtotal / 100,
    })),
  });
  await auditCreated(
    tx,
    actor,
    'purchase.created',
    { targetType: 'purchase', targetId: purchase.id },
    {
      ...rowValues(purchase),
      items: lines.map((line) => ({
        productId: line.productId,
        quantity: line.quantity,
        unitPrice: cents(line.unitPrice) / 100,
        subtotal: line.subtotal / 100,
      })),
    },
  );
  return findPurchaseOrThrow(tx, actor, purchase.id);
}

export async function findPurchase(
  db: Pick<PrismaClient, 'purchase' | 'paymentReceiptLink'> | Prisma.TransactionClient,
  actor: Actor,
  id: string,
): Promise<PurchaseWithRelations | null> {
  assertOwner(actor);
  const purchase = await db.purchase.findFirst({
    where: { id, organizationId: actor.organizationId, isDeleted: false },
    include: purchaseInclude,
  });
  if (!purchase) return null;
  const receipts = await receiptsOfPayments(db, actor.organizationId, purchase.payments.map((payment) => payment.id));
  return {
    ...purchase,
    payments: purchase.payments.map((payment) => ({ ...payment, receipts: receipts.get(payment.id) ?? [] })),
  };
}

async function findPurchaseOrThrow(tx: Prisma.TransactionClient, actor: Actor, id: string) {
  const purchase = await findPurchase(tx, actor, id);
  if (!purchase) throw notFound();
  return purchase;
}

async function lockPurchase(tx: Prisma.TransactionClient, actor: Actor, id: string) {
  const [row] = await tx.$queryRaw<
    {
      id: string;
      kind: PurchaseKind;
      status: PurchaseStatus;
      purchase_number: string;
      notes: string | null;
      total: { toString(): string };
    }[]
  >`
    SELECT id::text AS id, kind::text AS kind, status, purchase_number, notes, total FROM purchases
    WHERE id = ${id}::uuid AND organization_id = ${actor.organizationId}::uuid AND is_deleted = false
    FOR UPDATE`;
  if (!row) throw notFound();
  return row;
}

function auditPurchase(
  tx: Prisma.TransactionClient,
  actor: Actor,
  event: 'purchase.received' | 'purchase.cancelled',
  purchase: Awaited<ReturnType<typeof lockPurchase>>,
  values: Prisma.InputJsonObject,
): Promise<void> {
  return audit(tx, actor, event, {
    targetType: 'purchase',
    targetId: purchase.id,
    oldValues: { status: purchase.status },
    newValues: { ...values, purchaseNumber: purchase.purchase_number, total: Number(purchase.total.toString()) },
  });
}

async function saveCosts(tx: Prisma.TransactionClient, organizationId: string, changes: CostChange[]): Promise<void> {
  if (changes.length === 0) return;
  const ids = changes.map((change) => change.productId);
  const costs = changes.map((change) => fromCents(change.newCents).toFixed(2));
  await tx.$executeRaw`
    UPDATE products AS p SET cost_price = c.cost
    FROM unnest(${ids}::uuid[], ${costs}::numeric[]) AS c(id, cost)
    WHERE p.id = c.id AND p.organization_id = ${organizationId}::uuid`;
}

export async function receivePurchase(
  tx: Prisma.TransactionClient,
  actor: Actor,
  id: string,
  terms: ReceiptPaymentTerms = {},
): Promise<ReceivedPurchase> {
  assertOwner(actor);
  const purchase = await lockPurchase(tx, actor, id);
  if (purchase.status === 'RECEIVED') throw new RuleError('CONFLICT', ALREADY_RECEIVED_MESSAGE);
  if (purchase.status === 'CANCELLED') throw new RuleError('CONFLICT', CANCELLED_RECEIVE_MESSAGE);
  const owed = terms.payment
    ? cents(Number(purchase.total.toString())) -
      paidCentsOf({ payments: await tx.supplierPayment.findMany({ where: { purchaseId: purchase.id, isDeleted: false }, select: { amount: true } }) })
    : 0;
  if (terms.payment && owed <= 0) throw new RuleError('INVALID', ADVANCES_COVER_MESSAGE);

  const items = await tx.purchaseItem.findMany({
    where: { purchaseId: purchase.id, isDeleted: false },
    select: { productId: true, quantity: true, unitPrice: true },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  const deleted = await tx.product.findMany({
    where: { id: { in: items.map((item) => item.productId) }, organizationId: actor.organizationId, isDeleted: true },
    select: { name: true },
    orderBy: { name: 'asc' },
  });
  if (deleted.length > 0) throw new RuleError('INVALID', deletedProductsMessage(deleted.map((product) => product.name)));
  const productIds = [...new Set(items.map((item) => item.productId))].sort();
  const onHand = await lockProducts(tx, actor.organizationId, productIds);
  const costChanges = averageCostChanges(
    new Map(onHand.map((row) => [row.id, { stock: row.current_stock, costCents: cents(Number(row.cost)) }])),
    items.map((item) => ({ productId: item.productId, quantity: item.quantity, unitCostCents: cents(item.unitPrice.toNumber()) })),
  );
  await recordStockLines(
    tx,
    actor,
    items.map((item) => ({
      productId: item.productId,
      storeId: null,
      type: 'IN' as const,
      quantity: item.quantity,
      reason: `Recepción de compra ${purchase.purchase_number}`,
      reference: purchase.id,
    })),
  );
  await saveCosts(tx, actor.organizationId, costChanges);
  const now = new Date();
  await tx.purchase.update({
    where: { id: purchase.id },
    data: { status: 'RECEIVED', receivedDate: now, updatedAt: now },
  });
  await auditPurchase(tx, actor, 'purchase.received', purchase, {
    status: 'RECEIVED',
    ...(costChanges.length > 0
      ? {
          costChanges: costChanges.map((change) => ({
            productId: change.productId,
            previousCost: fromCents(change.previousCents),
            newCost: fromCents(change.newCents),
          })),
        }
      : {}),
  });
  if (terms.payment) {
    await recordPurchasePayment(tx, actor, purchase.id, {
      amount: terms.payment.amount ?? fromCents(owed),
      paymentMethodId: terms.payment.paymentMethodId,
    });
  }
  if (terms.plan) await setPurchasePaymentPlan(tx, actor, purchase.id, terms.plan);
  const previousCosts = new Map(onHand.map((row) => [row.id, Number(row.cost)]));
  const belowCost = (await findBelowCostProducts(tx, actor, {}, { ids: productIds })).map((product) => {
    const previousCost = previousCosts.get(product.id) ?? product.costPrice;
    const { salePrice } = product;
    return {
      ...product,
      previousCost,
      alreadyBelowCost: lossPerUnit({ isActive: true, costPrice: previousCost, salePrice }) !== null,
    };
  });
  return { ...(await findPurchaseOrThrow(tx, actor, purchase.id)), belowCost };
}

export async function cancelPurchase(
  tx: Prisma.TransactionClient,
  actor: Actor,
  id: string,
  reason?: string | null,
): Promise<PurchaseWithRelations> {
  assertOwner(actor);
  const purchase = await lockPurchase(tx, actor, id);
  if (purchase.kind === 'OPENING_BALANCE') throw new RuleError('CONFLICT', OPENING_BALANCE_CANCEL_MESSAGE);
  if (purchase.status === 'RECEIVED') throw new RuleError('CONFLICT', RECEIVED_CANCEL_MESSAGE);
  if (purchase.status === 'CANCELLED') throw new RuleError('CONFLICT', ALREADY_CANCELLED_MESSAGE);
  if (await tx.supplierPayment.count({ where: { purchaseId: purchase.id, isDeleted: false } })) {
    throw new RuleError('CONFLICT', HAS_PAYMENTS_CANCEL_MESSAGE);
  }

  const why = reason?.trim();
  const notes = why ? [purchase.notes, `CANCELADO: ${why}`].filter(Boolean).join('\n') : purchase.notes;
  await tx.purchase.update({
    where: { id: purchase.id },
    data: { status: 'CANCELLED', notes, updatedAt: new Date() },
  });
  await auditPurchase(tx, actor, 'purchase.cancelled', purchase, { status: 'CANCELLED', reason: why || null });
  return findPurchaseOrThrow(tx, actor, purchase.id);
}

const payableSelect = {
  status: true,
  total: true,
  paymentsTracked: true,
  planFrequency: true,
  planInstallment: true,
  planFirstDate: true,
  payments: { where: { isDeleted: false }, select: { amount: true, paymentDate: true } },
  discounts: { where: { isDeleted: false }, select: { amount: true } },
} satisfies Prisma.PurchaseSelect;

const listSelect = {
  id: true,
  purchaseNumber: true,
  kind: true,
  owedMarkedAt: true,
  ...payableSelect,
  purchaseDate: true,
  receivedDate: true,
  createdAt: true,
  supplier: { select: { id: true, name: true } },
  _count: { select: { purchaseItems: { where: { isDeleted: false } } } },
} satisfies Prisma.PurchaseSelect;

export type PurchaseListItem = Prisma.PurchaseGetPayload<{ select: typeof listSelect }>;

export interface PurchaseListFilters {
  kind?: PurchaseKind | undefined;
  status?: PurchaseStatus | undefined;
  paymentStatus?: PurchasePaymentStatus | undefined;
  overdue?: boolean | undefined;
  supplierId?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function idsWithPayable(
  db: Pick<PrismaClient, 'purchase'>,
  scope: { organizationId: string; isDeleted: boolean; kind: PurchaseKind },
  { paymentStatus, overdue }: Pick<PurchaseListFilters, 'paymentStatus' | 'overdue'>,
): Promise<string[]> {
  const received = await db.purchase.findMany({
    where: {
      ...scope,
      status: 'RECEIVED',
      ...(paymentStatus ? { paymentsTracked: paymentStatus !== 'NO_PAYMENT_DATA' } : {}),
      ...(overdue ? { paymentsTracked: true, planFrequency: { not: null } } : {}),
    },
    select: { id: true, ...payableSelect },
  });
  const now = new Date();
  return received
    .filter((purchase) => {
      const payable = purchasePayable(purchase, now);
      if (paymentStatus && payable.paymentStatus !== paymentStatus) return false;
      if (overdue !== undefined && payable.overdue > 0 !== overdue) return false;
      return true;
    })
    .map(({ id }) => id);
}

const NEWEST_FIRST: Prisma.PurchaseOrderByWithRelationInput[] = [{ createdAt: 'desc' }, { id: 'desc' }];

export async function listPurchases(
  db: Pick<PrismaClient, 'purchase'>,
  actor: Actor,
  filters: PurchaseListFilters,
  page: PageRequest,
): Promise<Page<PurchaseListItem>> {
  assertOwner(actor);
  const scope = { organizationId: actor.organizationId, isDeleted: false, kind: filters.kind ?? 'PURCHASE' };
  let after: string | undefined;
  if (page.cursor) {
    const [id = ''] = decodeCursor(page.cursor, 1);
    const anchor = UUID.test(id) ? await db.purchase.findFirst({ where: { ...scope, id }, select: { id: true } }) : null;
    if (!anchor) throw new InvalidCursorError();
    after = anchor.id;
  }
  const { status, supplierId, from, to, paymentStatus, overdue } = filters;
  const rows = await db.purchase.findMany({
    where: {
      ...scope,
      ...(status ? { status } : {}),
      ...(paymentStatus || overdue !== undefined
        ? { id: { in: await idsWithPayable(db, scope, { paymentStatus, overdue }) } }
        : {}),
      ...(supplierId ? { supplierId } : {}),
      ...(from || to
        ? {
            purchaseDate: {
              ...(from ? { gte: businessDayStart(from) } : {}),
              ...(to ? { lt: businessDayBounds(to).lt } : {}),
            },
          }
        : {}),
    },
    select: listSelect,
    orderBy: NEWEST_FIRST,
    take: page.limit + (after ? 2 : 1),
    ...(after ? { cursor: { id: after } } : {}),
  });
  const next = rows[0]?.id === after ? rows.slice(1) : rows;
  const data = next.slice(0, page.limit);
  const last = data.at(-1);
  return { data, nextCursor: next.length > page.limit && last ? encodeCursor([last.id]) : null };
}
