import { Prisma, PrismaClient, StockMovement } from '@pos/core/prisma/client';
import { AUTOMATIC_ENTRY_REASON } from '@pos/core/stock';
import { ActionResponse } from '@/interfaces';
import type { Actor } from '@/lib/auth/actor';
import { idSchema, invalidInput } from '../common.schemas';
import { isTransactionConflict, transactionConflictResponse, TRANSACTION_OPTIONS } from '../transaction-errors';
import { auditStockAdjustment, lockProductStock, setProductStock, StockMovementError } from './record-stock-movement';
import { stockMovementInclude } from './stock-movement.include';
import type { UpdateStockMovementInput } from './stock-movement.schemas';

/**
 * Borrado de movimientos de stock para un actor ya autorizado. La acción
 * `deleteStockMovement` resuelve el actor de la sesión y llama aquí con el
 * cliente de Prisma compartido, lo que permite probar contra PostgreSQL real.
 *
 * La comprobación de "último movimiento" y la reversión del stock viven en la
 * misma transacción y con la fila del producto bloqueada: mientras se borra,
 * nadie más puede mover ese producto, así el stock siempre coincide con el
 * libro de movimientos.
 */

class MovementNotFoundError extends Error {}
class NotLastMovementError extends Error {}
class AutomaticEntryError extends Error {}

/** #327: the Entrada automática por venta sin stock has a fixed reason and stays as the approval left it. */
const automaticEntry = {
  status: 409,
  message: 'La entrada automática por venta sin stock no se puede cambiar ni eliminar',
  data: null,
} as const;

const notFound = { status: 404, message: 'Movimiento de stock no encontrado', data: null } as const;

/** Edits the descriptive fields of a movement; quantity and type never change. */
export const updateStockMovementForActor = async (
  db: PrismaClient,
  actor: Actor,
  movementId: string,
  updates: UpdateStockMovementInput
): Promise<ActionResponse<StockMovement | null>> => {
  const where = { id: movementId, organizationId: actor.organizationId };
  const existing = await db.stockMovement.findFirst({ where, select: { reason: true } });
  if (!existing) return notFound;
  if (existing.reason === AUTOMATIC_ENTRY_REASON) return automaticEntry;
  const data = await db.stockMovement.update({ where, data: updates, include: stockMovementInclude });
  return { status: 200, message: 'Movimiento de stock actualizado exitosamente', data };
};

const deleteMovement = async (
  tx: Prisma.TransactionClient,
  actor: Actor,
  movementId: string
): Promise<void> => {
  const { organizationId } = actor;
  const found = await tx.stockMovement.findFirst({
    where: { id: movementId, organizationId },
    select: { id: true, productId: true },
  });
  if (!found) throw new MovementNotFoundError();

  // Mismo orden que recordStockMovement: primero el producto, luego el libro.
  const currentStock = await lockProductStock(tx, organizationId, found.productId);

  // Bajo el bloqueo: otro borrado pudo eliminar el movimiento mientras esperábamos.
  const movement = await tx.stockMovement.findFirst({
    where: { id: movementId, organizationId },
    select: { id: true, productId: true, previousStock: true, storeId: true, type: true, reason: true },
  });
  if (!movement) throw new MovementNotFoundError();
  if (movement.reason === AUTOMATIC_ENTRY_REASON) throw new AutomaticEntryError();

  const last = await tx.stockMovement.findFirst({
    where: { organizationId, productId: movement.productId },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: { id: true },
  });
  if (last?.id !== movement.id) throw new NotLastMovementError();

  await setProductStock(tx, organizationId, movement.productId, movement.previousStock);
  await tx.stockMovement.delete({ where: { id: movement.id } });
  await auditStockAdjustment(tx, actor, {
    productId: movement.productId,
    storeId: movement.storeId,
    type: movement.type,
    previousStock: currentStock,
    newStock: movement.previousStock,
    reason: 'Movimiento eliminado',
  });
};

export const deleteStockMovementForActor = async (
  db: PrismaClient,
  actor: Actor,
  movementId: string
): Promise<ActionResponse> => {
  const id = idSchema.safeParse(movementId);
  if (!id.success) return invalidInput('ID del movimiento de stock es requerido');

  try {
    await db.$transaction((tx) => deleteMovement(tx, actor, id.data), TRANSACTION_OPTIONS);
    return { status: 200, message: 'Movimiento de stock eliminado exitosamente', data: null };
  } catch (error) {
    if (error instanceof MovementNotFoundError) return notFound;
    if (error instanceof AutomaticEntryError) return automaticEntry;
    if (error instanceof NotLastMovementError) {
      return {
        status: 409,
        message: 'Solo se puede eliminar el último movimiento de stock registrado',
        data: null,
      };
    }
    if (error instanceof StockMovementError) return invalidInput(error.message);
    if (isTransactionConflict(error)) return transactionConflictResponse();
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
      return { status: 404, message: 'Movimiento de stock no encontrado', data: null };
    }
    console.error('Error deleting stock movement:', error);
    return { status: 500, message: 'Error interno del servidor', data: null };
  }
};
