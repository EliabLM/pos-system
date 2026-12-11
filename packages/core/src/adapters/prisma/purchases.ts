import type { Prisma, PrismaClient, PurchaseStatus } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { businessDayBounds, businessDayKey, businessDayStart } from '../../domain/business-day.js';
import { RuleError } from '../../domain/errors.js';
import { assertOwner } from '../../domain/owner-only.js';
import { decodeCursor, encodeCursor, InvalidCursorError, type Page, type PageRequest } from '../../domain/pagination.js';
import { audit } from './audit.js';
import { recordStockLines } from './stock.js';

/**
 * Compras a proveedores (GLOSSARY.md), shared by the web and the API (ADR 0002).
 * Administration only: only the OWNER reads and writes them.
 * - the number (`COMP-AAAAMMDD-0001`, business day of Colombia) is taken under
 *   an advisory lock of the organization, so two purchases never share it;
 * - the total and every subtotal come from the items, never from the client;
 * - receiving needs a pending purchase and records an Entrada per item; it does
 *   not change the cost of the product (#344);
 * - only a pending purchase is cancelled, with its reason: what a received one
 *   brought in is undone with a Salida or an Ajuste of stock (#353);
 * - receiving and cancelling are audited, with the purchase number (#394).
 *
 * Writes run inside the caller's transaction (`runIdempotent()` in the API) and
 * check everything before their first write (ADR 0003). Only types are imported
 * from Prisma: the unit tests of the web bundle this module.
 */
export const PURCHASE_NOT_FOUND_MESSAGE = 'Compra no encontrada';
export const SUPPLIER_MISSING_MESSAGE = 'El proveedor especificado no existe';
export const PRODUCTS_MISSING_MESSAGE = 'Uno o más productos no existen o están inactivos';
export const RECEIVED_CANCEL_MESSAGE =
  'No se puede cancelar una compra recibida: su mercancía ya entró al inventario. Para deshacerla, registra una Salida o un Ajuste de stock';
export const ALREADY_CANCELLED_MESSAGE = 'La compra ya está cancelada';
export const ALREADY_RECEIVED_MESSAGE = 'La compra ya fue recibida';
export const CANCELLED_RECEIVE_MESSAGE = 'No se puede recibir una compra cancelada';
export const TOTAL_TOO_LARGE_MESSAGE = 'El total de la compra no puede pasar de 9.999.999.999,99';
/** Most a `Decimal(12,2)` holds, in cents. */
const MAX_TOTAL_CENTS = 999_999_999_999;

const deletedProductsMessage = (names: string[]) =>
  `No se puede recibir la compra porque ${
    names.length === 1 ? 'este producto fue eliminado' : 'estos productos fueron eliminados'
  }: ${names.join(', ')}`;

const notFound = () => new RuleError('NOT_FOUND', PURCHASE_NOT_FOUND_MESSAGE);

/** What the web and the API show of a purchase: supplier and items with their product. */
export const purchaseInclude = {
  supplier: true,
  purchaseItems: {
    where: { isDeleted: false },
    include: { product: { include: { brand: true, category: true, unitMeasure: true } } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  },
  _count: { select: { purchaseItems: true } },
} satisfies Prisma.PurchaseInclude;

export type PurchaseWithRelations = Prisma.PurchaseGetPayload<{ include: typeof purchaseInclude }>;

export interface PurchaseItemInput {
  productId: string;
  /** A positive whole number. */
  quantity: number;
  /** Unit cost, up to two decimals. */
  unitPrice: number;
}

export interface NewPurchase {
  supplierId: string;
  /** Without it, now. */
  purchaseDate?: Date | undefined;
  notes?: string | null | undefined;
  items: PurchaseItemInput[];
}

/** Money in whole cents: sums of costs never drift. */
const cents = (amount: number) => Math.round(amount * 100);

/**
 * Takes the next number of the organization's business day. Call it inside the
 * transaction that creates the purchase: the advisory lock is held until it
 * ends, and the date is read after waiting for it.
 */
async function nextPurchaseNumber(
  tx: Prisma.TransactionClient,
  organizationId: string,
): Promise<{ purchaseNumber: string; createdAt: Date }> {
  // A stable per-tenant lock also serializes different days of this tenant.
  // Hash collisions only add contention; the MAX query remains tenant-scoped.
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${organizationId}::text, 0))::text`;

  const createdAt = new Date();
  const day = businessDayKey(createdAt).replace(/-/g, '');
  const prefix = `COMP-${day}-`;
  const pattern = `^COMP-${day}-[0-9]{4,}$`;
  // Every matching number counts, deleted ones and historical gaps included.
  // Numeric (not bigint) keeps arbitrarily large valid suffixes.
  const [row] = await tx.$queryRaw<{ ordinal: { toString(): string } }[]>`
    SELECT COALESCE(MAX(SUBSTRING(purchase_number FROM ${prefix.length + 1}::integer)::numeric), 0) AS ordinal
    FROM purchases
    WHERE organization_id = ${organizationId}::uuid
      AND purchase_number ~ ${pattern}
  `;
  const next = BigInt(row?.ordinal.toString() ?? '0') + BigInt(1);
  return { purchaseNumber: `${prefix}${String(next).padStart(4, '0')}`, createdAt };
}

/** Creates a pending purchase with its items; returns it as `findPurchase` does. */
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

  const lines = input.items.map((item) => ({ ...item, subtotal: item.quantity * cents(item.unitPrice) }));
  const total = lines.reduce((sum, line) => sum + line.subtotal, 0);
  // No cost is negative, so a total that fits means every subtotal fits.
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
    select: { id: true },
  });
  await tx.purchaseItem.createMany({
    // One millisecond apart: the items keep the order they were asked in.
    data: lines.map((line, index) => ({
      createdAt: new Date(createdAt.getTime() + index),
      purchaseId: purchase.id,
      productId: line.productId,
      quantity: line.quantity,
      unitPrice: cents(line.unitPrice) / 100,
      subtotal: line.subtotal / 100,
    })),
  });
  return findPurchaseOrThrow(tx, actor, purchase.id);
}

/** A purchase of the organization with its supplier and items, or null. */
export async function findPurchase(
  db: Pick<PrismaClient, 'purchase'> | Prisma.TransactionClient,
  actor: Actor,
  id: string,
): Promise<PurchaseWithRelations | null> {
  assertOwner(actor);
  return db.purchase.findFirst({
    where: { id, organizationId: actor.organizationId, isDeleted: false },
    include: purchaseInclude,
  });
}

async function findPurchaseOrThrow(tx: Prisma.TransactionClient, actor: Actor, id: string) {
  const purchase = await findPurchase(tx, actor, id);
  if (!purchase) throw notFound();
  return purchase;
}

/** Locks the purchase for the rest of the transaction and reads its state. */
async function lockPurchase(tx: Prisma.TransactionClient, actor: Actor, id: string) {
  const [row] = await tx.$queryRaw<
    { id: string; status: PurchaseStatus; purchase_number: string; notes: string | null; total: { toString(): string } }[]
  >`
    SELECT id::text AS id, status, purchase_number, notes, total FROM purchases
    WHERE id = ${id}::uuid AND organization_id = ${actor.organizationId}::uuid AND is_deleted = false
    FOR UPDATE`;
  if (!row) throw notFound();
  return row;
}

/** Audit row of what happened to a pending purchase (#394). */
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

/**
 * Receives a pending purchase: every item adds its quantity to the stock as an
 * Entrada, referencing the purchase. The cost of the product does not change.
 */
export async function receivePurchase(
  tx: Prisma.TransactionClient,
  actor: Actor,
  id: string,
): Promise<PurchaseWithRelations> {
  assertOwner(actor);
  const purchase = await lockPurchase(tx, actor, id);
  if (purchase.status === 'RECEIVED') throw new RuleError('CONFLICT', ALREADY_RECEIVED_MESSAGE);
  if (purchase.status === 'CANCELLED') throw new RuleError('CONFLICT', CANCELLED_RECEIVE_MESSAGE);

  const items = await tx.purchaseItem.findMany({
    where: { purchaseId: purchase.id, isDeleted: false },
    select: { productId: true, quantity: true },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  const deleted = await tx.product.findMany({
    where: { id: { in: items.map((item) => item.productId) }, organizationId: actor.organizationId, isDeleted: true },
    select: { name: true },
    orderBy: { name: 'asc' },
  });
  if (deleted.length > 0) throw new RuleError('INVALID', deletedProductsMessage(deleted.map((product) => product.name)));
  // Purchases are of the organization, not of a store.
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
  const now = new Date();
  await tx.purchase.update({
    where: { id: purchase.id },
    data: { status: 'RECEIVED', receivedDate: now, updatedAt: now },
  });
  await auditPurchase(tx, actor, 'purchase.received', purchase, { status: 'RECEIVED' });
  return findPurchaseOrThrow(tx, actor, purchase.id);
}

/**
 * Cancels a pending purchase. The reason stays in its notes (`CANCELADO: …`),
 * as the web did. A received one is refused: its stock already came in.
 */
export async function cancelPurchase(
  tx: Prisma.TransactionClient,
  actor: Actor,
  id: string,
  reason?: string | null,
): Promise<PurchaseWithRelations> {
  assertOwner(actor);
  const purchase = await lockPurchase(tx, actor, id);
  if (purchase.status === 'RECEIVED') throw new RuleError('CONFLICT', RECEIVED_CANCEL_MESSAGE);
  if (purchase.status === 'CANCELLED') throw new RuleError('CONFLICT', ALREADY_CANCELLED_MESSAGE);

  const why = reason?.trim();
  const notes = why ? [purchase.notes, `CANCELADO: ${why}`].filter(Boolean).join('\n') : purchase.notes;
  await tx.purchase.update({
    where: { id: purchase.id },
    data: { status: 'CANCELLED', notes, updatedAt: new Date() },
  });
  await auditPurchase(tx, actor, 'purchase.cancelled', purchase, { status: 'CANCELLED', reason: why || null });
  return findPurchaseOrThrow(tx, actor, purchase.id);
}

/** A purchase of a list: who it is from, its state and its total. */
const listSelect = {
  id: true,
  purchaseNumber: true,
  status: true,
  total: true,
  purchaseDate: true,
  receivedDate: true,
  createdAt: true,
  supplier: { select: { id: true, name: true } },
  _count: { select: { purchaseItems: { where: { isDeleted: false } } } },
} satisfies Prisma.PurchaseSelect;

export type PurchaseListItem = Prisma.PurchaseGetPayload<{ select: typeof listSelect }>;

export interface PurchaseListFilters {
  status?: PurchaseStatus | undefined;
  supplierId?: string | undefined;
  /** First and last business day (`YYYY-MM-DD`, America/Bogota) of `purchaseDate`, both included. */
  from?: string | undefined;
  to?: string | undefined;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Newest first; the id breaks the ties, so every purchase has one place. */
const NEWEST_FIRST: Prisma.PurchaseOrderByWithRelationInput[] = [{ createdAt: 'desc' }, { id: 'desc' }];

/**
 * One page by cursor of the purchases, newest first. The cursor carries the id
 * of the last purchase seen; PostgreSQL compares its date with all its
 * precision. That purchase may no longer match the filters (it was received
 * meanwhile), so it is dropped only if it comes back.
 */
export async function listPurchases(
  db: Pick<PrismaClient, 'purchase'>,
  actor: Actor,
  filters: PurchaseListFilters,
  page: PageRequest,
): Promise<Page<PurchaseListItem>> {
  assertOwner(actor);
  const scope = { organizationId: actor.organizationId, isDeleted: false };
  let after: string | undefined;
  if (page.cursor) {
    const [id = ''] = decodeCursor(page.cursor, 1);
    const anchor = UUID.test(id) ? await db.purchase.findFirst({ where: { ...scope, id }, select: { id: true } }) : null;
    if (!anchor) throw new InvalidCursorError();
    after = anchor.id;
  }
  const { status, supplierId, from, to } = filters;
  const rows = await db.purchase.findMany({
    where: {
      ...scope,
      ...(status ? { status } : {}),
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
    // One more says there is a next page; another one, the cursor's own row.
    take: page.limit + (after ? 2 : 1),
    ...(after ? { cursor: { id: after } } : {}),
  });
  const next = rows[0]?.id === after ? rows.slice(1) : rows;
  const data = next.slice(0, page.limit);
  const last = data.at(-1);
  return { data, nextCursor: next.length > page.limit && last ? encodeCursor([last.id]) : null };
}

export interface PurchaseSearch {
  supplierId?: string | undefined;
  status?: PurchaseStatus | undefined;
  dateFrom?: Date | undefined;
  dateTo?: Date | undefined;
  search?: string | undefined;
  minAmount?: number | undefined;
  maxAmount?: number | undefined;
}

/** The purchases as the web reads them: numbered pages, newest first. */
export async function findPurchases(
  db: Pick<PrismaClient, 'purchase'>,
  actor: Actor,
  filters: PurchaseSearch,
  { page, limit, includeDeleted = false }: { page: number; limit: number; includeDeleted?: boolean },
) {
  assertOwner(actor);
  const where: Prisma.PurchaseWhereInput = {
    organizationId: actor.organizationId,
    isDeleted: includeDeleted ? undefined : false,
  };
  if (filters.supplierId) where.supplierId = filters.supplierId;
  if (filters.status) where.status = filters.status;
  if (filters.dateFrom || filters.dateTo) where.purchaseDate = { gte: filters.dateFrom, lte: filters.dateTo };
  if (filters.minAmount !== undefined || filters.maxAmount !== undefined) {
    where.total = { gte: filters.minAmount, lte: filters.maxAmount };
  }
  if (filters.search) {
    where.OR = [
      { purchaseNumber: { contains: filters.search, mode: 'insensitive' } },
      { notes: { contains: filters.search, mode: 'insensitive' } },
      { supplier: { name: { contains: filters.search, mode: 'insensitive' } } },
    ];
  }
  const [total, purchases] = await Promise.all([
    db.purchase.count({ where }),
    db.purchase.findMany({
      where,
      include: purchaseInclude,
      orderBy: NEWEST_FIRST,
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);
  return { purchases, total };
}
