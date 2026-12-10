import type { PrismaClient } from '@pos/core/prisma/client';
import { RuleError } from '@pos/core/errors';
import {
  findPendingSale,
  listPendingSales,
  PENDING_SALE_NOT_FOUND_MESSAGE,
  requestSaleApproval,
  withdrawPendingSale,
  type PendingSaleRecord,
} from '@pos/core/pending-sales';
import type { ActionResponse } from '@/interfaces';
import type { Actor } from '@/lib/auth/actor';
import { createSaleInputSchema, idSchema, type CreateSaleInput } from '../sale/sale.schemas';
import { ruleErrorResponse, TRANSACTION_OPTIONS } from '../transaction-errors';

/**
 * Venta pendiente de aprobación (#326) for an actor already authorized. NOT
 * server actions: `pending-sale.actions.ts` resolves the actor of the session
 * and calls here with the shared Prisma client, so they are tested against
 * real PostgreSQL without Next's session. Every rule lives in the core.
 */

/** How many of the latest pending sales the web shows. */
const SHOWN = 50;

const invalidInput = (message = 'Datos inválidos') => ({ status: 400, message, data: null }) as const;
const internalError = () => ({ status: 500, message: 'Error interno del servidor', data: null }) as const;

const failure = (error: unknown, what: string) => {
  if (error instanceof RuleError) return ruleErrorResponse(error);
  console.error(`Error ${what}:`, error);
  return internalError();
};

/** Sends the sale for the owner's approval: same input as creating a sale, without the date. */
export const requestApprovalForActor = async (
  db: PrismaClient,
  actor: Actor,
  input: CreateSaleInput
): Promise<ActionResponse<PendingSaleRecord | null>> => {
  const parsed = createSaleInputSchema.safeParse(input);
  if (!parsed.success) return invalidInput(parsed.error.issues[0]?.message ?? 'Datos de venta inválidos');
  const { saleData, saleItems, salePayments } = parsed.data;
  try {
    const pending = await db.$transaction(async (tx) => {
      const { id } = await requestSaleApproval(tx, actor, {
        storeId: saleData.storeId,
        sellerId: saleData.sellerId,
        customerId: saleData.customerId,
        status: saleData.status,
        dueDate: saleData.dueDate,
        notes: saleData.notes,
        items: saleItems,
        payments: salePayments ?? [],
      });
      return findPendingSale(tx, actor, id);
    }, TRANSACTION_OPTIONS);
    return { status: 201, message: 'Venta enviada para aprobación', data: pending };
  } catch (error) {
    return failure(error, 'sending the sale for approval');
  }
};

/** The latest pending sales the actor reads: its own for an ADMIN, all for the OWNER. */
export const listPendingSalesForActor = async (
  db: PrismaClient,
  actor: Actor
): Promise<ActionResponse<PendingSaleRecord[] | null>> => {
  try {
    const page = await listPendingSales(db, actor, {}, { limit: SHOWN });
    return { status: 200, message: 'Ventas pendientes obtenidas', data: page.data };
  } catch (error) {
    return failure(error, 'listing pending sales');
  }
};

/** Whoever asked for the approval withdraws it while it waits. */
export const withdrawPendingSaleForActor = async (
  db: PrismaClient,
  actor: Actor,
  pendingSaleId: string
): Promise<ActionResponse<PendingSaleRecord | null>> => {
  const id = idSchema.safeParse(pendingSaleId);
  if (!id.success) return invalidInput('ID de venta pendiente es requerido');
  try {
    const pending = await db.$transaction(async (tx) => {
      await withdrawPendingSale(tx, actor, id.data);
      const found = await findPendingSale(tx, actor, id.data);
      if (!found) throw new RuleError('NOT_FOUND', PENDING_SALE_NOT_FOUND_MESSAGE);
      return found;
    }, TRANSACTION_OPTIONS);
    return { status: 200, message: 'Solicitud retirada: la venta quedó cancelada', data: pending };
  } catch (error) {
    return failure(error, 'withdrawing the pending sale');
  }
};
