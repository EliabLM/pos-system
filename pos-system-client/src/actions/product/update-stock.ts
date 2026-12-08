import { Prisma, PrismaClient, Product, StockMovementType } from '@/generated/prisma/client';
import { ActionResponse, Serialized } from '@/interfaces';
import type { Actor } from '@/lib/auth/actor';
import { serializeDecimals } from '../utils';
import { idSchema, invalidInput } from '../common.schemas';
import { isTransactionConflict, transactionConflictResponse, TRANSACTION_OPTIONS } from '../transaction-errors';
import { auditStockAdjustment, recordStockMovement, StockMovementError } from '../stock-movement/record-stock-movement';
import { productInclude } from './product.include';
import { updateStockInputSchema, type StockUpdateType } from './product.schemas';

/**
 * Ajustes de stock para un actor ya autorizado. La acción `updateStock` resuelve
 * el actor de la sesión y llama aquí con el cliente de Prisma compartido, lo
 * que permite probar contra PostgreSQL real sin la sesión de Next.
 *
 * INCREMENT y DECREMENT son movimientos IN/OUT relativos (decrementan solo si
 * alcanza) y SET es un ADJUSTMENT absoluto: todos pasan por
 * `recordStockMovement`, así el stock y su movimiento quedan en la misma
 * transacción y el stock nunca queda negativo.
 */

const productNotFound = () => ({ status: 404, message: 'Producto no encontrado', data: null }) as const;

const MOVEMENT: Record<
  StockUpdateType,
  { type: StockMovementType; reason: string }
> = {
  INCREMENT: { type: 'IN', reason: 'Incremento manual de stock' },
  DECREMENT: { type: 'OUT', reason: 'Decremento manual de stock' },
  SET: { type: 'ADJUSTMENT', reason: 'Ajuste manual de stock' },
};

export const updateStockForActor = async (
  db: PrismaClient,
  actor: Actor,
  productId: string,
  stockChange: number,
  type: StockUpdateType
): Promise<ActionResponse<Serialized<Product> | null>> => {
  const id = idSchema.safeParse(productId);
  if (!id.success) return invalidInput('ID del producto es requerido');
  const parsed = updateStockInputSchema.safeParse({ stockChange, type });
  if (!parsed.success) return invalidInput('Operación de stock inválida');

  const exists = await db.product.findFirst({
    where: { id: id.data, organizationId: actor.organizationId, isDeleted: false },
    select: { id: true },
  });
  if (!exists) return productNotFound();

  const movement = MOVEMENT[parsed.data.type];

  try {
    const updated = await db.$transaction(async (tx) => {
      const recorded = await recordStockMovement(tx, actor.organizationId, actor.userId, {
        productId: id.data,
        storeId: null,
        type: movement.type,
        quantity: parsed.data.stockChange,
        reason: movement.reason,
        reference: null,
      });
      await auditStockAdjustment(tx, actor, recorded);

      return tx.product.findFirstOrThrow({
        where: { id: id.data, organizationId: actor.organizationId, isDeleted: false },
        include: productInclude,
      });
    }, TRANSACTION_OPTIONS);

    return {
      status: 200,
      message: 'Stock actualizado exitosamente',
      data: serializeDecimals(updated),
    };
  } catch (error) {
    if (error instanceof StockMovementError) {
      return { status: 400, message: error.message, data: null };
    }
    if (isTransactionConflict(error)) return transactionConflictResponse();
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') {
      return invalidInput('Una de las referencias especificadas no existe');
    }
    console.error('Error updating stock:', error);
    return { status: 500, message: 'Error interno del servidor', data: null };
  }
};
