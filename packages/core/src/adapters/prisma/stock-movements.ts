import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { businessDayBounds, businessDayStart } from '../../domain/business-day.js';
import { RuleError } from '../../domain/errors.js';
import { blankToNull } from '../../domain/optional-text.js';
import { assertOwner } from '../../domain/owner-only.js';
import { decodeCursor, encodeCursor, InvalidCursorError, type Page, type PageRequest } from '../../domain/pagination.js';
import { audit, type AuditActor } from './audit.js';
import { AUTOMATIC_ENTRY_REASON, LAST_MOVEMENT_FIRST, movementTimes, recordStockLines } from './stock.js';

/**
 * Movimientos de stock (GLOSSARY.md) a person records by hand, shared by the
 * web and the API (ADR 0002). Inventory is the owner's: reads included. The
 * rules live here once:
 * - an Entrada and a Salida are relative and apply in one UPDATE; a Salida
 *   only if the stock is enough;
 * - an Ajuste sets the counted quantity, with the product row locked, and may
 *   leave 0;
 * - every movement keeps the stock before and after it;
 * - a batch locks its products in id order, so two batches cannot deadlock;
 * - every movement made by hand is audited;
 * - only the last movement of a product is deleted, and only if it was made by
 *   hand; deleting it puts its stock back. What a sale, its anulación, a
 *   compra or the Entrada automática por venta sin stock wrote is never
 *   deleted: the stock would no longer match them.
 *
 * In messages they are Entrada, Salida and Ajuste: `IN`, `OUT` and
 * `ADJUSTMENT` are only the stored values.
 */
export type StockMovementKind = 'IN' | 'OUT' | 'ADJUSTMENT';

export const STOCK_MOVEMENT_NOT_FOUND_MESSAGE = 'Movimiento de stock no encontrado';
export const NOT_LAST_MOVEMENT_MESSAGE =
  'Solo se puede eliminar el último movimiento de stock del producto. Para corregir uno anterior, registra un Ajuste';
export const AUTOMATIC_ENTRY_LOCKED_MESSAGE = 'La Entrada automática por venta sin stock no se puede eliminar';
export const SALE_MOVEMENT_LOCKED_MESSAGE =
  'Este movimiento viene de una venta y no se puede eliminar. Para corregir el stock, registra un Ajuste';
export const PURCHASE_MOVEMENT_LOCKED_MESSAGE =
  'Este movimiento viene de una compra y no se puede eliminar. Para corregir el stock, registra una Salida o un Ajuste';
export const RESERVED_REASON_MESSAGE = `El motivo "${AUTOMATIC_ENTRY_REASON}" está reservado para el sistema. Escribe otro`;
const PRODUCT_NOT_FOUND_MESSAGE = 'El producto especificado no existe o no pertenece a la organización';
const STORE_NOT_FOUND_MESSAGE = 'La tienda especificada no existe';
const REPEATED_ADJUSTMENT_MESSAGE = 'Un Ajuste no puede llevar el mismo producto dos veces';
/** Most products one request moves: a full count of a store fits. */
export const MAX_MOVEMENT_ITEMS = 500;
export const MAX_MOVEMENT_QUANTITY = 1_000_000_000;

/** What the API and the app show of a movement. */
export const stockMovementSelect = {
  id: true,
  type: true,
  quantity: true,
  previousStock: true,
  newStock: true,
  reason: true,
  reference: true,
  storeId: true,
  createdAt: true,
  product: { select: { id: true, name: true } },
  user: { select: { id: true, name: true } },
} satisfies Prisma.StockMovementSelect;

export type StockMovementView = Prisma.StockMovementGetPayload<{ select: typeof stockMovementSelect }>;

/** What the web shows of a movement: the whole product, with its catalogues. */
export const stockMovementInclude = {
  product: { include: { brand: true, category: true, unitMeasure: true } },
  user: { select: { id: true, email: true, name: true } },
} satisfies Prisma.StockMovementInclude;

export type StockMovementWithRelations = Prisma.StockMovementGetPayload<{ include: typeof stockMovementInclude }>;

export interface StockMovementItem {
  productId: string;
  /** Units that enter or leave; for an Ajuste, the units counted. */
  quantity: number;
}

export interface ManualStockMovement {
  type: StockMovementKind;
  items: StockMovementItem[];
  reason?: string | null | undefined;
  reference?: string | null | undefined;
  storeId?: string | null | undefined;
}

type Tx = Prisma.TransactionClient;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Writer = Pick<Actor, 'organizationId' | 'userId'>;

const typeName: Record<StockMovementKind, string> = { IN: 'Entrada', OUT: 'Salida', ADJUSTMENT: 'Ajuste' };

function assertItems({ type, items }: ManualStockMovement): void {
  if (items.length === 0) throw new RuleError('INVALID', 'Envía al menos un producto');
  if (items.length > MAX_MOVEMENT_ITEMS) {
    throw new RuleError('INVALID', `Un movimiento lleva como máximo ${MAX_MOVEMENT_ITEMS} productos`);
  }
  const minimum = type === 'ADJUSTMENT' ? 0 : 1;
  for (const { quantity } of items) {
    if (!Number.isInteger(quantity) || quantity < minimum || quantity > MAX_MOVEMENT_QUANTITY) {
      throw new RuleError(
        'INVALID',
        type === 'ADJUSTMENT'
          ? 'La cantidad contada debe ser un número entero de 0 o más'
          : `La cantidad de una ${typeName[type]} debe ser un número entero mayor a 0`,
      );
    }
  }
  if (type === 'ADJUSTMENT' && new Set(items.map((item) => item.productId)).size !== items.length) {
    throw new RuleError('INVALID', REPEATED_ADJUSTMENT_MESSAGE);
  }
}

/** NFC: an accent typed as its own character is the same letter. */
const comparable = (text: string) => text.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('es');

/** That reason marks what the approval of a sale writes: nobody types it. */
function assertReasonNotReserved(reason: string | null): void {
  if (reason && comparable(reason) === comparable(AUTOMATIC_ENTRY_REASON)) {
    throw new RuleError('INVALID', RESERVED_REASON_MESSAGE);
  }
}

async function assertStore(tx: Tx, organizationId: string, storeId: string | null): Promise<void> {
  if (!storeId) return;
  const store = await tx.store.findFirst({ where: { id: storeId, organizationId, isDeleted: false }, select: { id: true } });
  if (!store) throw new RuleError('INVALID', STORE_NOT_FOUND_MESSAGE);
}

/** Locks the products in id order and gives their stock: the caller writes it under the lock. */
async function lockProducts(tx: Tx, organizationId: string, productIds: string[]): Promise<Map<string, number>> {
  const ids = [...new Set(productIds)].sort();
  const locked = await tx.$queryRaw<{ id: string; current_stock: number }[]>`
    SELECT id::text AS id, current_stock FROM products
    WHERE id = ANY(${ids}::uuid[]) AND organization_id = ${organizationId}::uuid AND is_deleted = false
    ORDER BY id
    FOR UPDATE`;
  if (locked.length !== ids.length) throw new RuleError('INVALID', PRODUCT_NOT_FOUND_MESSAGE);
  return new Map(locked.map((row) => [row.id, row.current_stock]));
}

/** Writes the absolute stock of locked products in one UPDATE. */
async function setStock(tx: Tx, organizationId: string, stock: Map<string, number>): Promise<void> {
  const ids = [...stock.keys()];
  const values = ids.map((id) => stock.get(id) ?? 0);
  await tx.$executeRaw`
    UPDATE products AS p SET current_stock = s.stock
    FROM unnest(${ids}::uuid[], ${values}::int[]) AS s(id, stock)
    WHERE p.id = s.id AND p.organization_id = ${organizationId}::uuid`;
}

/** An Ajuste: each product takes the counted units, whatever it had. */
async function recordAdjustments(
  tx: Tx,
  writer: Writer,
  movement: ManualStockMovement,
  storeId: string | null,
): Promise<string[]> {
  const { organizationId, userId } = writer;
  const before = await lockProducts(
    tx,
    organizationId,
    movement.items.map((item) => item.productId),
  );
  await setStock(tx, organizationId, new Map(movement.items.map((item) => [item.productId, item.quantity])));
  const createdAt = movementTimes(movement.items.map((item) => item.productId));
  const created = await tx.stockMovement.createManyAndReturn({
    select: { id: true },
    data: movement.items.map((item, index) => ({
      organizationId,
      userId,
      productId: item.productId,
      storeId,
      type: 'ADJUSTMENT' as const,
      quantity: item.quantity,
      previousStock: before.get(item.productId) ?? 0,
      newStock: item.quantity,
      reason: movement.reason ?? null,
      reference: movement.reference ?? null,
      createdAt: createdAt[index],
    })),
  });
  return created.map((row) => row.id);
}

/** Audit row of a stock change made by hand (#27), not by a sale or a purchase. */
export function auditStockChange(
  tx: Pick<Tx, 'auditLog'>,
  actor: AuditActor,
  change: {
    productId: string;
    storeId: string | null;
    type: StockMovementKind;
    previousStock: number;
    newStock: number;
    reason: string | null;
  },
): Promise<void> {
  return audit(tx, actor, 'stock.adjusted', {
    targetType: 'product',
    targetId: change.productId,
    storeId: change.storeId,
    oldValues: { stock: change.previousStock },
    newValues: { stock: change.newStock, type: change.type, reason: change.reason },
  });
}

async function readMovements(tx: Tx, organizationId: string, ids: string[]): Promise<StockMovementView[]> {
  return tx.stockMovement.findMany({
    where: { id: { in: ids }, organizationId },
    select: stockMovementSelect,
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
}

/**
 * Records an Entrada, a Salida or an Ajuste of one or more products inside
 * the caller's transaction (the API runs it in `runIdempotent`), audits each
 * movement and gives them back. Throws `InsufficientStockError` (409) when a
 * Salida does not fit, `RuleError` for the rest.
 */
export async function recordStockMovements(
  tx: Tx,
  actor: Actor,
  movement: ManualStockMovement,
): Promise<StockMovementView[]> {
  assertOwner(actor);
  assertItems(movement);
  const storeId = movement.storeId ?? null;
  await assertStore(tx, actor.organizationId, storeId);
  const reason = blankToNull(movement.reason) ?? null;
  const reference = blankToNull(movement.reference) ?? null;
  assertReasonNotReserved(reason);
  const ids =
    movement.type === 'ADJUSTMENT'
      ? await recordAdjustments(tx, actor, { ...movement, reason, reference }, storeId)
      : await recordStockLines(
          tx,
          actor,
          movement.items.map((item) => ({
            productId: item.productId,
            storeId,
            type: movement.type as 'IN' | 'OUT',
            quantity: item.quantity,
            reason,
            reference,
          })),
        );
  const recorded = await readMovements(tx, actor.organizationId, ids);
  for (const row of recorded) {
    await auditStockChange(tx, actor, {
      productId: row.product.id,
      storeId: row.storeId,
      type: row.type,
      previousStock: row.previousStock,
      newStock: row.newStock,
      reason: row.reason,
    });
  }
  return recorded;
}

/** An Entrada written by another use case, such as the recepción of a compra. */
export interface StockEntry {
  productId: string;
  /** A positive whole number. */
  quantity: number;
  storeId: string | null;
  reason: string | null;
  /** What caused it, such as the purchase number. */
  reference: string | null;
}

/**
 * Records Entradas inside a transaction the caller already opened (and
 * authorized), with the same lock and stock rules as the rest. They get no
 * `stock.adjusted` row, as nothing a sale or a compra moves does: the use case
 * that calls it audits what it does, if it needs to. Gives the ids of the
 * movements.
 */
export function recordStockEntries(tx: Tx, writer: Writer, entries: StockEntry[]): Promise<string[]> {
  return recordStockLines(
    tx,
    writer,
    entries.map((entry) => ({ ...entry, type: 'IN' as const })),
  );
}

/**
 * Why a movement was not made by hand, or null if it was. A sale, its
 * anulación and the recepción of a compra write the id of their record as the
 * `reference`; a movement by hand carries free text there, or nothing.
 */
async function lockedBySource(tx: Tx, organizationId: string, reference: string | null): Promise<string | null> {
  if (!reference || !UUID.test(reference)) return null;
  const sale = await tx.sale.findFirst({ where: { id: reference, organizationId }, select: { id: true } });
  if (sale) return SALE_MOVEMENT_LOCKED_MESSAGE;
  const purchase = await tx.purchase.findFirst({ where: { id: reference, organizationId }, select: { id: true } });
  return purchase ? PURCHASE_MOVEMENT_LOCKED_MESSAGE : null;
}

/**
 * Deletes the last movement of its product and puts the stock it had before
 * back, with the product locked, so nobody moves it meanwhile; the change is
 * audited. Gives the product's stock as it stays.
 */
export async function deleteLastStockMovement(
  db: PrismaClient,
  actor: Actor,
  movementId: string,
): Promise<{ productId: string; currentStock: number }> {
  assertOwner(actor);
  const { organizationId } = actor;
  return db.$transaction(
    async (tx) => {
      const found = await tx.stockMovement.findFirst({
        where: { id: movementId, organizationId },
        select: { productId: true },
      });
      if (!found) throw new RuleError('NOT_FOUND', STOCK_MOVEMENT_NOT_FOUND_MESSAGE);
      // Same order as every stock write: the product first, then the movements.
      const locked = await lockProducts(tx, organizationId, [found.productId]).catch(() => {
        throw new RuleError('NOT_FOUND', STOCK_MOVEMENT_NOT_FOUND_MESSAGE);
      });
      const currentStock = locked.get(found.productId) ?? 0;

      // Under the lock: another delete may have taken it while this one waited.
      const movement = await tx.stockMovement.findFirst({
        where: { id: movementId, organizationId },
        select: { id: true, productId: true, previousStock: true, storeId: true, type: true, reason: true, reference: true },
      });
      if (!movement) throw new RuleError('NOT_FOUND', STOCK_MOVEMENT_NOT_FOUND_MESSAGE);
      if (movement.reason === AUTOMATIC_ENTRY_REASON) throw new RuleError('CONFLICT', AUTOMATIC_ENTRY_LOCKED_MESSAGE);
      const sourceMessage = await lockedBySource(tx, organizationId, movement.reference);
      if (sourceMessage) throw new RuleError('CONFLICT', sourceMessage);
      const last = await tx.stockMovement.findFirst({
        where: { organizationId, productId: movement.productId },
        orderBy: [...LAST_MOVEMENT_FIRST],
        select: { id: true },
      });
      if (last?.id !== movement.id) throw new RuleError('CONFLICT', NOT_LAST_MOVEMENT_MESSAGE);

      await setStock(tx, organizationId, new Map([[movement.productId, movement.previousStock]]));
      await tx.stockMovement.delete({ where: { id: movement.id } });
      await auditStockChange(tx, actor, {
        productId: movement.productId,
        storeId: movement.storeId,
        type: movement.type,
        previousStock: currentStock,
        newStock: movement.previousStock,
        reason: 'Movimiento eliminado',
      });
      return { productId: movement.productId, currentStock: movement.previousStock };
    },
    { maxWait: 10_000, timeout: 30_000 },
  );
}

export interface StockMovementFilters {
  productId?: string | undefined;
  type?: StockMovementKind | undefined;
  /** First business day (`YYYY-MM-DD`), included. */
  from?: string | undefined;
  /** Last business day (`YYYY-MM-DD`), included. */
  to?: string | undefined;
}

const dateWhere = ({ from, to }: StockMovementFilters): Prisma.StockMovementWhereInput =>
  from || to
    ? {
        createdAt: {
          ...(from ? { gte: businessDayStart(from) } : {}),
          ...(to ? { lt: businessDayBounds(to).lt } : {}),
        },
      }
    : {};

/**
 * One page of the movements, newest first. The cursor carries the id of the
 * last movement seen, and PostgreSQL compares its time with all its precision.
 */
export async function listStockMovements(
  db: Pick<PrismaClient, 'stockMovement'>,
  actor: Actor,
  filters: StockMovementFilters,
  page: PageRequest,
): Promise<Page<StockMovementView>> {
  assertOwner(actor);
  const scope = { organizationId: actor.organizationId };
  let after: string | undefined;
  if (page.cursor) {
    const [id = ''] = decodeCursor(page.cursor, 1);
    const anchor = UUID.test(id)
      ? await db.stockMovement.findFirst({ where: { ...scope, id }, select: { id: true } })
      : null;
    if (!anchor) throw new InvalidCursorError();
    after = anchor.id;
  }
  const rows = await db.stockMovement.findMany({
    where: {
      ...scope,
      ...(filters.productId ? { productId: filters.productId } : {}),
      ...(filters.type ? { type: filters.type } : {}),
      ...dateWhere(filters),
    },
    select: stockMovementSelect,
    orderBy: [...LAST_MOVEMENT_FIRST],
    // One more says there is a next page; another one, the cursor's own row.
    take: page.limit + (after ? 2 : 1),
    ...(after ? { cursor: { id: after } } : {}),
  });
  const next = rows[0]?.id === after ? rows.slice(1) : rows;
  const data = next.slice(0, page.limit);
  const last = data.at(-1);
  return { data, nextCursor: next.length > page.limit && last ? encodeCursor([last.id]) : null };
}

/** The filters of the web's Movimientos screen. */
export interface StockMovementSearch {
  productId?: string | undefined;
  type?: StockMovementKind | undefined;
  userId?: string | undefined;
  storeId?: string | undefined;
  dateFrom?: Date | undefined;
  dateTo?: Date | undefined;
  search?: string | undefined;
}

/** The movements as the web reads them: numbered pages, newest first. */
export async function findStockMovements(
  db: Pick<PrismaClient, 'stockMovement'>,
  actor: Actor,
  filters: StockMovementSearch,
  { page, limit }: { page: number; limit: number },
): Promise<{ movements: StockMovementWithRelations[]; total: number }> {
  assertOwner(actor);
  const where: Prisma.StockMovementWhereInput = { organizationId: actor.organizationId };
  if (filters.productId) where.productId = filters.productId;
  if (filters.type) where.type = filters.type;
  if (filters.userId) where.userId = filters.userId;
  if (filters.storeId) where.storeId = filters.storeId;
  if (filters.dateFrom || filters.dateTo) {
    where.createdAt = {
      ...(filters.dateFrom ? { gte: filters.dateFrom } : {}),
      ...(filters.dateTo ? { lte: filters.dateTo } : {}),
    };
  }
  if (filters.search) {
    const contains = { contains: filters.search, mode: 'insensitive' as const };
    where.OR = [{ reason: contains }, { reference: contains }, { product: { name: contains } }];
  }
  const [total, movements] = await Promise.all([
    db.stockMovement.count({ where }),
    db.stockMovement.findMany({
      where,
      include: stockMovementInclude,
      orderBy: [...LAST_MOVEMENT_FIRST],
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);
  return { movements, total };
}

/** One movement as the web shows it, or a 404. */
export async function findStockMovement(
  db: Pick<PrismaClient, 'stockMovement'>,
  actor: Actor,
  id: string,
): Promise<StockMovementWithRelations> {
  assertOwner(actor);
  const movement = await db.stockMovement.findFirst({
    where: { id, organizationId: actor.organizationId },
    include: stockMovementInclude,
  });
  if (!movement) throw new RuleError('NOT_FOUND', STOCK_MOVEMENT_NOT_FOUND_MESSAGE);
  return movement;
}
