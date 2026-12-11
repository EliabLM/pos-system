import type { Prisma } from '../../generated/prisma/client.js';
import { RuleError } from '../../domain/errors.js';

/** A product the sale asks more units of than there are. */
export interface StockShortage {
  productId: string;
  productName: string;
  /** Units the sale asks for. */
  requested: number;
  /** Units on hand. */
  available: number;
}

/** Stock is not enough: says it for every short product (#230). */
export class InsufficientStockError extends RuleError {
  constructor(
    message: string,
    readonly shortages: StockShortage[],
  ) {
    super('CONFLICT', message);
    this.name = 'InsufficientStockError';
  }
}

/**
 * Reason of the Entrada automática por venta sin stock (GLOSSARY.md): what the
 * owner's approval adds so a sale short of stock leaves none negative. Its
 * `reference` is the sale; it is never edited nor deleted.
 */
export const AUTOMATIC_ENTRY_REASON = 'Entrada automática por venta sin stock';

/** Most units `products.current_stock` (int4) holds. */
export const MAX_STOCK = 2_147_483_647;

/** Entry or exit of a sale or purchase line. */
export interface StockLine {
  productId: string;
  storeId: string | null;
  type: 'IN' | 'OUT';
  /** A positive whole number. */
  quantity: number;
  reason: string | null;
  reference: string | null;
}

/**
 * When each movement of a batch happened, taken once its products are locked:
 * the default `now()` would be the start of the transaction, and one that
 * waited on the lock would look older than the one it waited for. A product
 * that repeats in the batch gets one more millisecond per line, so the last
 * movement of a product (`LAST_MOVEMENT_FIRST`) is always the last one written.
 */
export function movementTimes(productIds: readonly string[]): Date[] {
  const now = Date.now();
  const seen = new Map<string, number>();
  return productIds.map((productId) => {
    const index = seen.get(productId) ?? 0;
    seen.set(productId, index + 1);
    return new Date(now + index);
  });
}

/** Newest first: the first movement of a product in this order is its last one. */
export const LAST_MOVEMENT_FIRST = [{ createdAt: 'desc' }, { id: 'desc' }] as const satisfies Prisma.StockMovementOrderByWithRelationInput[];

/**
 * Moves the stock of a batch of lines inside the caller's transaction, in a
 * fixed number of queries whatever the number of lines (#28): locks the
 * products in id order (two batches over the same products cannot deadlock),
 * checks that every exit fits and no stock passes `MAX_STOCK`, applies the net change per product in one
 * UPDATE and writes the movements in one insert, with previous and new stock
 * chained when a product repeats.
 *
 * Every check happens before the first write and no statement can fail on a
 * rule, so a rejection leaves the transaction usable (ADR 0003). Throws
 * `InsufficientStockError` with every short product. Gives the ids of the
 * movements it wrote.
 */
export async function recordStockLines(
  tx: Prisma.TransactionClient,
  actor: { organizationId: string; userId: string },
  lines: StockLine[],
): Promise<string[]> {
  if (lines.length === 0) return [];
  for (const line of lines) {
    if (!Number.isInteger(line.quantity) || line.quantity <= 0) {
      throw new RuleError('INVALID', 'La cantidad debe ser mayor a 0');
    }
  }
  const { organizationId, userId } = actor;
  const signed = (line: StockLine) => (line.type === 'IN' ? line.quantity : -line.quantity);
  const netChange = new Map<string, number>();
  for (const line of lines) netChange.set(line.productId, (netChange.get(line.productId) ?? 0) + signed(line));
  const productIds = [...netChange.keys()].sort();

  const locked = await tx.$queryRaw<{ id: string; name: string; current_stock: number }[]>`
    SELECT id::text AS id, name, current_stock FROM products
    WHERE id = ANY(${productIds}::uuid[]) AND organization_id = ${organizationId}::uuid AND is_deleted = false
    ORDER BY id
    FOR UPDATE`;
  if (locked.length !== productIds.length) {
    throw new RuleError('INVALID', 'El producto especificado no existe o no pertenece a la organización');
  }
  const stockById = new Map(locked.map((row) => [row.id, row]));
  const productOf = (productId: string) => stockById.get(productId) as (typeof locked)[number];

  // Replays the lines in order: an exit needs the stock on hand at that point.
  const running = new Map(locked.map((row) => [row.id, row.current_stock]));
  const shortIds = new Set<string>();
  let shortMessage: string | null = null;
  const rows = lines.map((line) => {
    const previousStock = running.get(line.productId) ?? 0;
    const newStock = previousStock + signed(line);
    if (newStock < 0) {
      shortIds.add(line.productId);
      shortMessage ??= `Stock insuficiente para ${productOf(line.productId).name}. Disponible: ${previousStock}, Requerido: ${line.quantity}`;
    }
    if (newStock > MAX_STOCK) {
      throw new RuleError(
        'INVALID',
        `El stock de ${productOf(line.productId).name} pasaría de ${MAX_STOCK.toLocaleString('es-CO')} unidades, el máximo que se puede registrar`,
      );
    }
    running.set(line.productId, newStock);
    return { line, previousStock, newStock };
  });
  if (shortMessage) {
    throw new InsufficientStockError(
      shortMessage,
      [...shortIds].map((productId) => ({
        productId,
        productName: productOf(productId).name,
        requested: lines
          .filter((line) => line.productId === productId && line.type === 'OUT')
          .reduce((total, line) => total + line.quantity, 0),
        available: productOf(productId).current_stock,
      })),
    );
  }

  const deltas = productIds.map((id) => netChange.get(id) ?? 0);
  await tx.$executeRaw`
    UPDATE products AS p SET current_stock = p.current_stock + d.delta
    FROM unnest(${productIds}::uuid[], ${deltas}::int[]) AS d(id, delta)
    WHERE p.id = d.id AND p.organization_id = ${organizationId}::uuid`;

  const createdAt = movementTimes(lines.map((line) => line.productId));
  const created = await tx.stockMovement.createManyAndReturn({
    select: { id: true },
    data: rows.map(({ line, previousStock, newStock }, index) => ({
      productId: line.productId,
      storeId: line.storeId,
      type: line.type,
      quantity: line.quantity,
      reason: line.reason,
      reference: line.reference,
      userId,
      organizationId,
      previousStock,
      newStock,
      createdAt: createdAt[index],
    })),
  });
  return created.map((row) => row.id);
}

/**
 * What a batch of exits would leave short, with the stock read now and nothing
 * locked: the products whose units add up to more than there are. Says what
 * is missing; `recordStockLines` is the one that decides, inside its lock.
 */
export async function stockShortages(
  db: Pick<Prisma.TransactionClient, 'product'>,
  organizationId: string,
  lines: { productId: string; quantity: number }[],
): Promise<StockShortage[]> {
  const requested = new Map<string, number>();
  for (const line of lines) requested.set(line.productId, (requested.get(line.productId) ?? 0) + line.quantity);
  const products = await db.product.findMany({
    where: { id: { in: [...requested.keys()] }, organizationId },
    select: { id: true, name: true, currentStock: true },
    orderBy: { name: 'asc' },
  });
  return products.flatMap((product) => {
    const units = requested.get(product.id) ?? 0;
    const available = Math.max(product.currentStock, 0);
    return units > available
      ? [{ productId: product.id, productName: product.name, requested: units, available }]
      : [];
  });
}
