import type { Prisma } from '../../generated/prisma/client.js';
import { RuleError } from '../../domain/errors.js';

export interface StockShortage {
  productId: string;
  productName: string;
  requested: number;
  available: number;
}

export class InsufficientStockError extends RuleError {
  constructor(
    message: string,
    readonly shortages: StockShortage[],
  ) {
    super('CONFLICT', message);
    this.name = 'InsufficientStockError';
  }
}

export const AUTOMATIC_ENTRY_REASON = 'Entrada automática por venta sin stock';

export const MAX_STOCK = 2_147_483_647;

export interface StockLine {
  productId: string;
  storeId: string | null;
  type: 'IN' | 'OUT';
  quantity: number;
  reason: string | null;
  reference: string | null;
}

export function movementTimes(productIds: readonly string[]): Date[] {
  const now = Date.now();
  const seen = new Map<string, number>();
  return productIds.map((productId) => {
    const index = seen.get(productId) ?? 0;
    seen.set(productId, index + 1);
    return new Date(now + index);
  });
}

export const LAST_MOVEMENT_FIRST = [{ createdAt: 'desc' }, { id: 'desc' }] as const satisfies Prisma.StockMovementOrderByWithRelationInput[];

export const PRODUCT_MISSING_MESSAGE = 'El producto especificado no existe o no pertenece a la organización';

export interface LockedProduct {
  id: string;
  name: string;
  current_stock: number;
  cost: string;
}

export function lockProducts(
  tx: Prisma.TransactionClient,
  organizationId: string,
  productIds: readonly string[],
): Promise<LockedProduct[]> {
  return tx.$queryRaw<LockedProduct[]>`
    SELECT id::text AS id, name, current_stock, cost_price::text AS cost FROM products
    WHERE id = ANY(${productIds}::uuid[]) AND organization_id = ${organizationId}::uuid AND is_deleted = false
    ORDER BY id
    FOR UPDATE`;
}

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

  const locked = await lockProducts(tx, organizationId, productIds);
  if (locked.length !== productIds.length) {
    throw new RuleError('INVALID', PRODUCT_MISSING_MESSAGE);
  }
  const stockById = new Map(locked.map((row) => [row.id, row]));
  const productOf = (productId: string) => stockById.get(productId) as (typeof locked)[number];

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
