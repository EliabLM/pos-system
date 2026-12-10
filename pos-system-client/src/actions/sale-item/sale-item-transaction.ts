import { Prisma, PrismaClient, SaleItem } from '@pos/core/prisma/client';
import { ActionResponse, Serialized } from '@/interfaces';
import type { Actor } from '@/lib/auth/actor';
import { isShiftInClosingError, SHIFT_IN_CLOSING_MESSAGE } from '@pos/core/shifts';
import { serializeDecimals } from '../utils';
import { auditSaleDiscount } from '../sale/sale-discount';
import { calculateSaleTotals, lineSubtotal, toMoney } from '../sale/sale-totals';
import {
  idSchema,
  saleItemInputSchema,
  updateSaleItemInputSchema,
  type SaleItemInput,
  type UpdateSaleItemInput,
} from '../sale/sale.schemas';
import { recordStockMovement, StockMovementError } from '../stock-movement/record-stock-movement';
import { isTransactionConflict, transactionConflictResponse, TRANSACTION_OPTIONS } from '../transaction-errors';
import { saleItemInclude } from './sale-item.include';

/**
 * Ítems de venta para un actor ya autorizado. Las acciones (`addSaleItem`,
 * `updateSaleItem`, `deleteSaleItem`) resuelven el actor de la sesión y llaman
 * aquí con el cliente de Prisma compartido, lo que permite probar contra
 * PostgreSQL real sin la sesión de Next.
 *
 * Cada cambio de cantidad pasa por `recordStockMovement` dentro de la misma
 * transacción, con la venta bloqueada: el stock se descuenta solo si alcanza y
 * dos cajas que agregan ítems a la vez no pisan el stock ni los totales.
 */

const invalidInput = (message: string) => ({ status: 400, message, data: null }) as const;
const internalError = () => ({ status: 500, message: 'Error interno del servidor', data: null }) as const;
const saleNotFound = () => ({ status: 404, message: 'Venta no encontrada', data: null }) as const;
const itemNotFound = () => ({ status: 404, message: 'Artículo no encontrado', data: null }) as const;

class SaleNotFoundError extends Error {}
class ItemNotFoundError extends Error {}
class SaleItemRuleError extends Error {}
class ProductNotAvailableError extends Error {}
class UnitMeasureNotAvailableError extends Error {}
class NotLastItemError extends Error {}

/**
 * Bloquea la venta (misma fila que bloquea la anulación) y devuelve sus datos.
 * Los ítems de una venta se serializan con este bloqueo, así sus totales y su
 * stock no pierden actualizaciones. Devuelve null si no existe o es de otra
 * organización.
 */
const lockSale = async (tx: Prisma.TransactionClient, organizationId: string, saleId: string) => {
  const locked = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM sales
    WHERE id = ${saleId}::uuid AND organization_id = ${organizationId}::uuid AND is_deleted = false
    FOR UPDATE`;
  if (locked.length === 0) return null;
  return tx.sale.findFirst({
    where: { id: saleId, organizationId, isDeleted: false },
    select: { id: true, status: true, storeId: true, saleNumber: true },
  });
};

const recalculateTotals = async (tx: Prisma.TransactionClient, saleId: string) => {
  const items = await tx.saleItem.findMany({ where: { saleId, isDeleted: false } });
  const { subtotal, total } = calculateSaleTotals(
    items.map((item) => ({ quantity: item.quantity, unitPrice: item.unitPrice }))
  );
  await tx.sale.update({
    where: { id: saleId },
    data: { subtotal, total, updatedAt: new Date() },
  });
};

const itemErrorResponse = (error: unknown, context: string) => {
  if (isShiftInClosingError(error)) return { status: 409, message: SHIFT_IN_CLOSING_MESSAGE, data: null } as const;
  if (error instanceof StockMovementError) return invalidInput(error.message);
  if (isTransactionConflict(error)) return transactionConflictResponse();
  if (error instanceof SaleItemRuleError) return invalidInput(error.message);
  if (error instanceof ProductNotAvailableError) return invalidInput('Producto no encontrado o inactivo');
  if (error instanceof UnitMeasureNotAvailableError) return invalidInput('La unidad de medida no existe');
  if (error instanceof NotLastItemError) {
    return invalidInput('No se puede eliminar el último artículo de la venta');
  }
  if (error instanceof SaleNotFoundError) return saleNotFound();
  if (error instanceof ItemNotFoundError) return itemNotFound();
  console.error(`Error ${context}:`, error);
  return internalError();
};

export const addSaleItemForActor = async (
  db: PrismaClient,
  actor: Actor,
  saleIdInput: string,
  itemInput: SaleItemInput
): Promise<ActionResponse<Serialized<SaleItem> | null>> => {
  const id = idSchema.safeParse(saleIdInput);
  const parsed = saleItemInputSchema.safeParse(itemInput);
  if (!id.success || !parsed.success) {
    return invalidInput('Cantidad debe ser mayor a 0 y precio no puede ser negativo');
  }
  const itemData = parsed.data;

  try {
    const item = await db.$transaction(async (tx) => {
      const sale = await lockSale(tx, actor.organizationId, id.data);
      if (!sale) throw new SaleNotFoundError();
      if (sale.status === 'CANCELLED') {
        throw new SaleItemRuleError('No se pueden agregar artículos a una venta cancelada');
      }

      const product = await tx.product.findFirst({
        where: {
          id: itemData.productId,
          organizationId: actor.organizationId,
          isDeleted: false,
          isActive: true,
        },
      });
      if (!product) throw new ProductNotAvailableError();

      if (itemData.unitMeasureId) {
        const unitMeasure = await tx.unitMeasure.findFirst({
          where: { id: itemData.unitMeasureId, organizationId: actor.organizationId, isDeleted: false },
          select: { id: true },
        });
        if (!unitMeasure) throw new UnitMeasureNotAvailableError();
      }

      const unitPrice = toMoney(itemData.unitPrice ?? product.salePrice);
      const created = await tx.saleItem.create({
        data: {
          productId: itemData.productId,
          unitMeasureId: itemData.unitMeasureId ?? null,
          quantity: itemData.quantity,
          unitPrice,
          saleId: sale.id,
          subtotal: lineSubtotal({ quantity: itemData.quantity, unitPrice }),
        },
        include: saleItemInclude,
      });

      await recordStockMovement(tx, actor.organizationId, actor.userId, {
        productId: itemData.productId,
        storeId: sale.storeId,
        type: 'OUT',
        quantity: itemData.quantity,
        reason: `Agregado a venta ${sale.saleNumber}`,
        reference: sale.id,
      });

      await auditSaleDiscount(tx, actor, sale, [
        { productId: product.id, quantity: itemData.quantity, listPrice: product.salePrice, unitPrice },
      ]);
      await recalculateTotals(tx, sale.id);
      return created;
    }, TRANSACTION_OPTIONS);

    return {
      status: 201,
      message: 'Artículo agregado a la venta exitosamente',
      data: serializeDecimals(item),
    };
  } catch (error) {
    return itemErrorResponse(error, 'adding sale item');
  }
};

export const updateSaleItemForActor = async (
  db: PrismaClient,
  actor: Actor,
  itemIdInput: string,
  updateInput: UpdateSaleItemInput
): Promise<ActionResponse<Serialized<SaleItem> | null>> => {
  const id = idSchema.safeParse(itemIdInput);
  if (!id.success) return invalidInput('ID del artículo es requerido');
  const parsed = updateSaleItemInputSchema.safeParse(updateInput);
  if (!parsed.success) return invalidInput('Cantidad o precio inválidos');
  const updateData = parsed.data;

  const existing = await db.saleItem.findFirst({
    where: {
      id: id.data,
      isDeleted: false,
      sale: { organizationId: actor.organizationId, isDeleted: false },
    },
    include: { sale: true },
  });
  if (!existing) return itemNotFound();
  if (existing.sale.status === 'CANCELLED') {
    return invalidInput('No se pueden modificar artículos de una venta cancelada');
  }
  if (updateData.quantity !== undefined && updateData.quantity <= 0) {
    return invalidInput('La cantidad debe ser mayor a 0');
  }
  if (updateData.unitPrice !== undefined && updateData.unitPrice < 0) {
    return invalidInput('El precio no puede ser negativo');
  }

  try {
    const updated = await db.$transaction(async (tx) => {
      const sale = await lockSale(tx, actor.organizationId, existing.saleId);
      if (!sale) throw new SaleNotFoundError();
      if (sale.status === 'CANCELLED') {
        throw new SaleItemRuleError('No se pueden modificar artículos de una venta cancelada');
      }

      // Bajo el bloqueo de la venta: otro borrado pudo llevarse el ítem.
      const current = await tx.saleItem.findFirst({ where: { id: id.data, isDeleted: false } });
      if (!current) throw new ItemNotFoundError();

      const newQuantity = updateData.quantity ?? current.quantity;
      const newUnitPrice = toMoney(updateData.unitPrice ?? current.unitPrice);
      const quantityDiff = newQuantity - current.quantity;

      if (quantityDiff !== 0) {
        await recordStockMovement(tx, actor.organizationId, actor.userId, {
          productId: current.productId,
          storeId: sale.storeId,
          type: quantityDiff > 0 ? 'OUT' : 'IN',
          quantity: Math.abs(quantityDiff),
          reason: `Ajuste en venta ${sale.saleNumber}`,
          reference: sale.id,
        });
      }

      const item = await tx.saleItem.update({
        where: { id: id.data },
        data: {
          quantity: newQuantity,
          unitPrice: newUnitPrice,
          subtotal: lineSubtotal({ quantity: newQuantity, unitPrice: newUnitPrice }),
          updatedAt: new Date(),
        },
        include: saleItemInclude,
      });

      // Only a price change can be a discount; keeping the agreed price is not.
      if (!newUnitPrice.equals(current.unitPrice)) {
        const { salePrice } = await tx.product.findFirstOrThrow({
          where: { id: current.productId, organizationId: actor.organizationId },
          select: { salePrice: true },
        });
        await auditSaleDiscount(tx, actor, sale, [
          { productId: current.productId, quantity: newQuantity, listPrice: salePrice, unitPrice: newUnitPrice },
        ]);
      }
      await recalculateTotals(tx, sale.id);
      return item;
    }, TRANSACTION_OPTIONS);

    return { status: 200, message: 'Artículo actualizado exitosamente', data: serializeDecimals(updated) };
  } catch (error) {
    return itemErrorResponse(error, 'updating sale item');
  }
};

export const deleteSaleItemForActor = async (
  db: PrismaClient,
  actor: Actor,
  itemIdInput: string
): Promise<ActionResponse> => {
  const id = idSchema.safeParse(itemIdInput);
  if (!id.success) return invalidInput('ID del artículo es requerido');

  const existing = await db.saleItem.findFirst({
    where: {
      id: id.data,
      isDeleted: false,
      sale: { organizationId: actor.organizationId, isDeleted: false },
    },
    include: { sale: true },
  });
  if (!existing) return itemNotFound();
  if (existing.sale.status === 'CANCELLED') {
    return invalidInput('No se pueden eliminar artículos de una venta cancelada');
  }

  try {
    await db.$transaction(async (tx) => {
      const sale = await lockSale(tx, actor.organizationId, existing.saleId);
      if (!sale) throw new SaleNotFoundError();
      if (sale.status === 'CANCELLED') {
        throw new SaleItemRuleError('No se pueden eliminar artículos de una venta cancelada');
      }

      const current = await tx.saleItem.findFirst({ where: { id: id.data, isDeleted: false } });
      if (!current) throw new ItemNotFoundError();

      const itemCount = await tx.saleItem.count({ where: { saleId: sale.id, isDeleted: false } });
      if (itemCount <= 1) throw new NotLastItemError();

      await tx.saleItem.update({
        where: { id: id.data },
        data: { isDeleted: true, deletedAt: new Date(), updatedAt: new Date() },
      });

      await recordStockMovement(tx, actor.organizationId, actor.userId, {
        productId: current.productId,
        storeId: sale.storeId,
        type: 'IN',
        quantity: current.quantity,
        reason: `Eliminación de artículo de venta ${sale.saleNumber}`,
        reference: sale.id,
      });

      await recalculateTotals(tx, sale.id);
    }, TRANSACTION_OPTIONS);

    return { status: 200, message: 'Artículo eliminado exitosamente', data: null };
  } catch (error) {
    return itemErrorResponse(error, 'deleting sale item');
  }
};
