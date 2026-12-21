import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { businessDayBounds, businessDayStart } from '../../domain/business-day.js';
import { RuleError } from '../../domain/errors.js';
import { blankToNull } from '../../domain/optional-text.js';
import { assertOwner } from '../../domain/owner-only.js';
import { decodeCursor, encodeCursor, InvalidCursorError, type Page, type PageRequest } from '../../domain/pagination.js';
import { audit, auditValues } from './audit.js';
import { auditCreated } from './bitacora.js';
import { AUTOMATIC_ENTRY_REASON, LAST_MOVEMENT_FIRST, lockProducts, movementTimes, recordStockLines } from './stock.js';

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
export const MAX_MOVEMENT_ITEMS = 500;
export const MAX_MOVEMENT_QUANTITY = 1_000_000_000;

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

export const stockMovementInclude = {
  product: { include: { brand: true, category: true, unitMeasure: true } },
  user: { select: { id: true, email: true, name: true } },
} satisfies Prisma.StockMovementInclude;

export type StockMovementWithRelations = Prisma.StockMovementGetPayload<{ include: typeof stockMovementInclude }>;

export interface StockMovementItem {
  productId: string;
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

const comparable = (text: string) => text.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('es');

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

async function lockStock(tx: Tx, organizationId: string, productIds: string[]): Promise<Map<string, number>> {
  const ids = [...new Set(productIds)].sort();
  const locked = await lockProducts(tx, organizationId, ids);
  if (locked.length !== ids.length) throw new RuleError('INVALID', PRODUCT_NOT_FOUND_MESSAGE);
  return new Map(locked.map((row) => [row.id, row.current_stock]));
}

async function setStock(tx: Tx, organizationId: string, stock: Map<string, number>): Promise<void> {
  const ids = [...stock.keys()];
  const values = ids.map((id) => stock.get(id) ?? 0);
  await tx.$executeRaw`
    UPDATE products AS p SET current_stock = s.stock
    FROM unnest(${ids}::uuid[], ${values}::int[]) AS s(id, stock)
    WHERE p.id = s.id AND p.organization_id = ${organizationId}::uuid`;
}

async function recordAdjustments(
  tx: Tx,
  writer: Writer,
  movement: ManualStockMovement,
  storeId: string | null,
): Promise<string[]> {
  const { organizationId, userId } = writer;
  const before = await lockStock(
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

const movementValues = (movement: {
  productId: string;
  storeId: string | null;
  type: StockMovementKind;
  quantity: number;
  previousStock: number;
  newStock: number;
  reason: string | null;
  reference: string | null;
}) => ({
  productId: movement.productId,
  storeId: movement.storeId,
  type: movement.type,
  quantity: movement.quantity,
  previousStock: movement.previousStock,
  newStock: movement.newStock,
  reason: movement.reason,
  reference: movement.reference,
});

const movementTarget = (id: string, storeId: string | null) => ({ targetType: 'stock_movement', targetId: id, storeId });

async function readMovements(tx: Tx, organizationId: string, ids: string[]): Promise<StockMovementView[]> {
  return tx.stockMovement.findMany({
    where: { id: { in: ids }, organizationId },
    select: stockMovementSelect,
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
}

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
    await auditCreated(
      tx,
      actor,
      'stock_movement.created',
      movementTarget(row.id, row.storeId),
      movementValues({ ...row, productId: row.product.id }),
    );
  }
  return recorded;
}

export interface StockMovementSource {
  type: 'sale' | 'purchase';
  id: string;
  number: string;
}

async function sourceOf(tx: Tx, organizationId: string, reference: string | null): Promise<StockMovementSource | null> {
  if (!reference || !UUID.test(reference)) return null;
  const sale = await tx.sale.findFirst({ where: { id: reference, organizationId }, select: { id: true, saleNumber: true } });
  if (sale) return { type: 'sale', id: sale.id, number: sale.saleNumber };
  const purchase = await tx.purchase.findFirst({
    where: { id: reference, organizationId },
    select: { id: true, purchaseNumber: true },
  });
  return purchase ? { type: 'purchase', id: purchase.id, number: purchase.purchaseNumber } : null;
}

async function deletionBlock(
  tx: Tx,
  organizationId: string,
  movement: { id: string; productId: string; reason: string | null },
  source: StockMovementSource | null,
): Promise<string | null> {
  if (movement.reason === AUTOMATIC_ENTRY_REASON) return AUTOMATIC_ENTRY_LOCKED_MESSAGE;
  if (source) return source.type === 'sale' ? SALE_MOVEMENT_LOCKED_MESSAGE : PURCHASE_MOVEMENT_LOCKED_MESSAGE;
  const last = await tx.stockMovement.findFirst({
    where: { organizationId, productId: movement.productId },
    orderBy: [...LAST_MOVEMENT_FIRST],
    select: { id: true },
  });
  return last?.id === movement.id ? null : NOT_LAST_MOVEMENT_MESSAGE;
}

export interface StockMovementDetail extends StockMovementView {
  source: StockMovementSource | null;
  deletion: { allowed: boolean; reason: string | null };
}

export async function readStockMovement(db: PrismaClient, actor: Actor, id: string): Promise<StockMovementDetail> {
  assertOwner(actor);
  const { organizationId } = actor;
  return db.$transaction(async (tx) => {
    const movement = await tx.stockMovement.findFirst({ where: { id, organizationId }, select: stockMovementSelect });
    if (!movement) throw new RuleError('NOT_FOUND', STOCK_MOVEMENT_NOT_FOUND_MESSAGE);
    const source = await sourceOf(tx, organizationId, movement.reference);
    const reason = await deletionBlock(
      tx,
      organizationId,
      { id, productId: movement.product.id, reason: movement.reason },
      source,
    );
    return { ...movement, source, deletion: { allowed: reason === null, reason } };
  });
}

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
      const locked = await lockStock(tx, organizationId, [found.productId]).catch(() => {
        throw new RuleError('NOT_FOUND', STOCK_MOVEMENT_NOT_FOUND_MESSAGE);
      });
      const currentStock = locked.get(found.productId) ?? 0;

      const movement = await tx.stockMovement.findFirst({
        where: { id: movementId, organizationId },
        select: {
          id: true,
          productId: true,
          storeId: true,
          type: true,
          quantity: true,
          previousStock: true,
          newStock: true,
          reason: true,
          reference: true,
        },
      });
      if (!movement) throw new RuleError('NOT_FOUND', STOCK_MOVEMENT_NOT_FOUND_MESSAGE);
      const source = await sourceOf(tx, organizationId, movement.reference);
      const blocked = await deletionBlock(tx, organizationId, movement, source);
      if (blocked) throw new RuleError('CONFLICT', blocked);

      await setStock(tx, organizationId, new Map([[movement.productId, movement.previousStock]]));
      await tx.stockMovement.delete({ where: { id: movement.id } });
      await audit(tx, actor, 'stock_movement.deleted', {
        ...movementTarget(movement.id, movement.storeId),
        oldValues: auditValues({ ...movementValues(movement), currentStock }),
        newValues: { currentStock: movement.previousStock },
      });
      return { productId: movement.productId, currentStock: movement.previousStock };
    },
    { maxWait: 10_000, timeout: 30_000 },
  );
}

export interface StockMovementFilters {
  productId?: string | undefined;
  type?: StockMovementKind | undefined;
  userId?: string | undefined;
  search?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
}

const searchWhere = (search: string | undefined): Prisma.StockMovementWhereInput => {
  if (!search) return {};
  const contains = { contains: search, mode: 'insensitive' as const };
  return { OR: [{ reason: contains }, { reference: contains }, { product: { name: contains } }] };
};

const dateWhere = ({ from, to }: StockMovementFilters): Prisma.StockMovementWhereInput =>
  from || to
    ? {
        createdAt: {
          ...(from ? { gte: businessDayStart(from) } : {}),
          ...(to ? { lt: businessDayBounds(to).lt } : {}),
        },
      }
    : {};

export async function listStockMovements(
  db: Pick<PrismaClient, 'stockMovement'>,
  actor: Actor,
  filters: StockMovementFilters,
  page: PageRequest,
): Promise<Page<StockMovementView> & { total: number }> {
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
  const where: Prisma.StockMovementWhereInput = {
    ...scope,
    ...(filters.productId ? { productId: filters.productId } : {}),
    ...(filters.type ? { type: filters.type } : {}),
    ...(filters.userId ? { userId: filters.userId } : {}),
    ...searchWhere(filters.search),
    ...dateWhere(filters),
  };
  const [total, rows] = await Promise.all([
    db.stockMovement.count({ where }),
    db.stockMovement.findMany({
      where,
      select: stockMovementSelect,
      orderBy: [...LAST_MOVEMENT_FIRST],
      take: page.limit + (after ? 2 : 1),
      ...(after ? { cursor: { id: after } } : {}),
    }),
  ]);
  const next = rows[0]?.id === after ? rows.slice(1) : rows;
  const data = next.slice(0, page.limit);
  const last = data.at(-1);
  return { data, nextCursor: next.length > page.limit && last ? encodeCursor([last.id]) : null, total };
}

export interface StockMovementSearch {
  productId?: string | undefined;
  type?: StockMovementKind | undefined;
  userId?: string | undefined;
  storeId?: string | undefined;
  dateFrom?: Date | undefined;
  dateTo?: Date | undefined;
  search?: string | undefined;
}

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
  Object.assign(where, searchWhere(filters.search));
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
