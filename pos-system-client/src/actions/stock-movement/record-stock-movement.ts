import { Prisma, StockMovement, StockMovementType } from '@pos/core/prisma/client';
import type { StockShortage } from '@/interfaces';
import { audit, type AuditActor } from '@pos/core/audit';
import { stockMovementInclude } from './stock-movement.include';

export interface StockMovementRecord {
  productId: string;
  storeId: string | null;
  type: StockMovementType;
  quantity: number;
  reason: string | null;
  reference: string | null;
}

/**
 * Regla de inventario rota (producto ajeno, stock insuficiente, cantidad
 * inválida). Se lanza para que la transacción del llamador se revierta entera;
 * el llamador la convierte en una respuesta 400 con `message`.
 */
export class StockMovementError extends Error {
  readonly status = 400;
}

/** A batch asks for more units than there are: says it for every short product (#230). */
export class InsufficientStockError extends StockMovementError {
  constructor(
    message: string,
    readonly shortages: StockShortage[]
  ) {
    super(message);
  }
}

const productNotFound = () =>
  new StockMovementError('El producto especificado no existe o no pertenece a la organización');

/**
 * Bloquea la fila del producto y devuelve su stock actual. El llamador ya está
 * dentro de una transacción; el bloqueo se mantiene hasta que termine.
 */
export const lockProductStock = async (
  tx: Prisma.TransactionClient,
  organizationId: string,
  productId: string
): Promise<number> => {
  const locked = await tx.$queryRaw<{ current_stock: number }[]>`
    SELECT current_stock FROM products
    WHERE id = ${productId}::uuid AND organization_id = ${organizationId}::uuid AND is_deleted = false
    FOR UPDATE`;
  if (locked.length === 0) throw productNotFound();
  return locked[0].current_stock;
};

/**
 * Escribe el stock absoluto del producto. Solo lo usan `recordStockMovement`
 * (ADJUSTMENT) y la reversión de un movimiento borrado, siempre con la fila
 * bloqueada por el llamador: ninguna acción escribe `currentStock` por su
 * cuenta.
 */
export const setProductStock = async (
  tx: Prisma.TransactionClient,
  organizationId: string,
  productId: string,
  stock: number
): Promise<void> => {
  const updated = await tx.product.updateMany({
    where: { id: productId, organizationId, isDeleted: false },
    data: { currentStock: stock },
  });
  if (updated.count === 0) throw productNotFound();
};

/**
 * Registra un movimiento de stock y actualiza el producto dentro de la
 * transacción `tx` del llamador. Helper interno, NO server action: el
 * llamador ya autorizó al actor y pasa su organización y usuario.
 *
 * IN y OUT cambian el stock de forma relativa en un solo UPDATE (OUT solo si
 * alcanza), así dos cajas que venden a la vez no pisan el valor de la otra.
 * Lanza `StockMovementError` si una regla falla; nunca deja escrituras a medias
 * porque todo vive en `tx`.
 */
export const recordStockMovement = async (
  tx: Prisma.TransactionClient,
  organizationId: string,
  userId: string,
  movement: StockMovementRecord
): Promise<StockMovement> => {
  if (!Number.isInteger(movement.quantity) || movement.quantity < 0) {
    throw new StockMovementError('La cantidad no puede ser negativa');
  }
  // Un ajuste puede dejar el stock en 0 (#51); entradas y salidas exigen > 0.
  if (movement.type !== 'ADJUSTMENT' && movement.quantity === 0) {
    throw new StockMovementError('La cantidad debe ser mayor a 0');
  }

  const where = { id: movement.productId, organizationId, isDeleted: false };
  let previousStock: number;
  let newStock: number;

  if (movement.type === 'ADJUSTMENT') {
    // Valor absoluto: se bloquea la fila para leer el stock anterior sin carreras.
    previousStock = await lockProductStock(tx, organizationId, movement.productId);
    newStock = movement.quantity;
    await setProductStock(tx, organizationId, movement.productId, newStock);
  } else if (movement.type === 'IN' || movement.type === 'OUT') {
    const delta = movement.type === 'IN' ? movement.quantity : -movement.quantity;
    const updated = await tx.product.updateMany({
      where: movement.type === 'OUT' ? { ...where, currentStock: { gte: movement.quantity } } : where,
      data: { currentStock: { increment: delta } },
    });
    if (updated.count === 0) {
      const product = await tx.product.findFirst({ where, select: { name: true, currentStock: true } });
      if (!product) throw productNotFound();
      throw new StockMovementError(
        `Stock insuficiente para ${product.name}. Disponible: ${product.currentStock}, Requerido: ${movement.quantity}`
      );
    }
    // La fila quedó bloqueada por el UPDATE: esta lectura ve nuestro valor.
    const product = await tx.product.findFirstOrThrow({ where, select: { currentStock: true } });
    newStock = product.currentStock;
    previousStock = newStock - delta;
  } else {
    throw new StockMovementError('Tipo de movimiento de stock inválido');
  }

  return tx.stockMovement.create({
    data: {
      productId: movement.productId,
      storeId: movement.storeId,
      type: movement.type,
      quantity: movement.quantity,
      reason: movement.reason,
      reference: movement.reference,
      userId,
      organizationId,
      previousStock,
      newStock,
    },
    include: stockMovementInclude,
  });
};

/** Audit row of a stock change made by hand (#27), not by a sale or purchase. */
export const auditStockAdjustment = (
  tx: Prisma.TransactionClient,
  actor: AuditActor,
  movement: {
    productId: string;
    storeId: string | null;
    type: StockMovementType;
    previousStock: number;
    newStock: number;
    reason: string | null;
  }
): Promise<void> =>
  audit(tx, actor, 'stock.adjusted', {
    targetType: 'product',
    targetId: movement.productId,
    storeId: movement.storeId,
    oldValues: { stock: movement.previousStock },
    newValues: { stock: movement.newStock, type: movement.type, reason: movement.reason },
  });

/** Entry or exit of a sale/purchase line; a batch never carries an ADJUSTMENT. */
export interface RelativeStockMovementRecord extends StockMovementRecord {
  type: 'IN' | 'OUT';
}

/**
 * Same as calling `recordStockMovement` for each line, in a fixed number of
 * queries whatever the number of lines (#28): locks the products in id order
 * (two batches over the same products cannot deadlock), checks that every
 * exit fits, applies the net change per product in one UPDATE and writes the
 * movements in one insert. Movements keep the order of `movements`, with
 * previous/new stock chained when a product repeats.
 *
 * Throws `StockMovementError` like `recordStockMovement`, so the caller's
 * transaction rolls back whole. When stock is not enough it is an
 * `InsufficientStockError` with every short product.
 */
export const recordStockMovements = async (
  tx: Prisma.TransactionClient,
  organizationId: string,
  userId: string,
  movements: RelativeStockMovementRecord[]
): Promise<void> => {
  if (movements.length === 0) return;
  for (const movement of movements) {
    if (movement.type !== 'IN' && movement.type !== 'OUT') {
      throw new StockMovementError('Tipo de movimiento de stock inválido');
    }
    if (!Number.isInteger(movement.quantity) || movement.quantity < 0) {
      throw new StockMovementError('La cantidad no puede ser negativa');
    }
    if (movement.quantity === 0) throw new StockMovementError('La cantidad debe ser mayor a 0');
  }

  const signed = (movement: RelativeStockMovementRecord) =>
    movement.type === 'IN' ? movement.quantity : -movement.quantity;
  const netChange = new Map<string, number>();
  for (const movement of movements) {
    netChange.set(movement.productId, (netChange.get(movement.productId) ?? 0) + signed(movement));
  }
  const productIds = [...netChange.keys()].sort();

  const locked = await tx.$queryRaw<{ id: string; name: string; current_stock: number }[]>`
    SELECT id::text AS id, name, current_stock FROM products
    WHERE id = ANY(${productIds}::uuid[]) AND organization_id = ${organizationId}::uuid AND is_deleted = false
    ORDER BY id
    FOR UPDATE`;
  if (locked.length !== productIds.length) throw productNotFound();
  const stockById = new Map(locked.map((row) => [row.id, row]));

  // Replays the lines in order, as one call per line would: an exit needs the
  // stock on hand at that point. The rows are locked, so nothing changes under us.
  const running = new Map(locked.map((row) => [row.id, row.current_stock]));
  const shortIds = new Set<string>();
  let shortMessage: string | null = null;
  const rows = movements.map((movement) => {
    const previousStock = running.get(movement.productId)!;
    const newStock = previousStock + signed(movement);
    if (newStock < 0) {
      shortIds.add(movement.productId);
      shortMessage ??= `Stock insuficiente para ${stockById.get(movement.productId)!.name}. Disponible: ${previousStock}, Requerido: ${movement.quantity}`;
    }
    running.set(movement.productId, newStock);
    return { movement, previousStock, newStock };
  });
  if (shortMessage) {
    throw new InsufficientStockError(
      shortMessage,
      [...shortIds].map((productId) => ({
        productId,
        productName: stockById.get(productId)!.name,
        requested: movements
          .filter((movement) => movement.productId === productId && movement.type === 'OUT')
          .reduce((total, movement) => total + movement.quantity, 0),
        available: stockById.get(productId)!.current_stock,
      }))
    );
  }

  const deltas = productIds.map((id) => netChange.get(id)!);
  await tx.$executeRaw`
    UPDATE products AS p SET current_stock = p.current_stock + d.delta
    FROM unnest(${productIds}::uuid[], ${deltas}::int[]) AS d(id, delta)
    WHERE p.id = d.id AND p.organization_id = ${organizationId}::uuid`;

  await tx.stockMovement.createMany({
    data: rows.map(({ movement, previousStock, newStock }) => ({
      productId: movement.productId,
      storeId: movement.storeId,
      type: movement.type,
      quantity: movement.quantity,
      reason: movement.reason,
      reference: movement.reference,
      userId,
      organizationId,
      previousStock,
      newStock,
    })),
  });
};
