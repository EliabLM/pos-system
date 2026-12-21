import { Prisma, PrismaClient, Sale } from '@pos/core/prisma/client';
import { ActionResponse, CreateSaleResponse } from '@/interfaces';
import type { Actor } from '@/lib/auth/actor';
import { cancelReasonError } from '@pos/core/cancel-reason';
import { RuleError } from '@pos/core/errors';
import { createSaleApprovingShortages } from '@pos/core/pending-sales';
import { cancelSale } from '@pos/core/sale-cancel';
import { createSale } from '@pos/core/sales';
import { InsufficientStockError } from '@pos/core/stock';
import { saleInclude } from './sale.include';
import { ruleErrorResponse, TRANSACTION_OPTIONS } from '../transaction-errors';
import { createSaleInputSchema, idSchema, type CreateSaleInput } from './sale.schemas';

const invalidInput = (message = 'Datos inválidos') =>
  ({ status: 400, message, data: null }) as const;
const internalError = () =>
  ({ status: 500, message: 'Error interno del servidor', data: null }) as const;

export const createSaleForActor = async (
  db: PrismaClient,
  actor: Actor,
  input: CreateSaleInput
): Promise<CreateSaleResponse<Sale | null>> => {
  const parsed = createSaleInputSchema.safeParse(input);
  if (!parsed.success) {
    return invalidInput(parsed.error.issues[0]?.message ?? 'Datos de venta inválidos');
  }
  const { saleData, saleItems, salePayments, approveWithoutStock } = parsed.data;
  const create = approveWithoutStock ? createSaleApprovingShortages : createSale;
  try {
    const newSale = await db.$transaction(async (tx) => {
      const { id } = await create(tx, actor, {
        storeId: saleData.storeId,
        sellerId: saleData.sellerId,
        customerId: saleData.customerId,
        status: saleData.status,
        saleDate: saleData.saleDate,
        dueDate: saleData.dueDate,
        notes: saleData.notes,
        items: saleItems,
        payments: salePayments ?? [],
      });
      return tx.sale.findUnique({ where: { id }, include: saleInclude });
    }, TRANSACTION_OPTIONS);
    return { status: 201, message: 'Venta creada exitosamente', data: newSale };
  } catch (error) {
    if (error instanceof InsufficientStockError) {
      return { ...invalidInput(error.message), stockShortages: error.shortages };
    }
    if (error instanceof RuleError) return ruleErrorResponse(error);
    console.error('Error creating sale:', error);
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2002') {
        return { status: 409, message: 'Ya existe una venta con ese número', data: null };
      }
      if (error.code === 'P2003') {
        return invalidInput('Una de las referencias especificadas no existe');
      }
    }
    return internalError();
  }
};

export const cancelSaleForActor = async (
  db: PrismaClient,
  actor: Actor,
  saleId: string,
  reason: string
): Promise<ActionResponse<Sale | null>> => {
  const id = idSchema.safeParse(saleId);
  if (!id.success) return invalidInput('ID de venta es requerido');
  const reasonError = cancelReasonError(reason);
  if (reasonError) return invalidInput(reasonError);
  try {
    const cancelledSale = await db.$transaction(async (tx) => {
      await cancelSale(tx, actor, id.data, { reason: reason.trim() });
      return tx.sale.findUnique({ where: { id: id.data }, include: saleInclude });
    }, TRANSACTION_OPTIONS);
    return { status: 200, message: 'Venta cancelada exitosamente', data: cancelledSale };
  } catch (error) {
    if (error instanceof RuleError) return ruleErrorResponse(error);
    console.error('Error cancelling sale:', error);
    return internalError();
  }
};
