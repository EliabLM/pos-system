import type { Prisma, PrismaClient } from '@pos/core/prisma/client';
import { RuleError } from '@pos/core/errors';
import {
  approvePendingSale,
  countPendingSales,
  findPendingSale,
  listPendingSales,
  PENDING_SALE_NOT_FOUND_MESSAGE,
  rejectPendingSale,
  requestSaleApproval,
  withdrawPendingSale,
  type PendingSaleRecord,
} from '@pos/core/pending-sales';
import type { ActionResponse } from '@/interfaces';
import type { Actor } from '@/lib/auth/actor';
import { createSaleInputSchema, idSchema, type CreateSaleInput } from '../sale/sale.schemas';
import { ruleErrorResponse, TRANSACTION_OPTIONS } from '../transaction-errors';

const SHOWN = 50;

const invalidInput = (message = 'Datos inválidos') => ({ status: 400, message, data: null }) as const;
const internalError = () => ({ status: 500, message: 'Error interno del servidor', data: null }) as const;

const failure = (error: unknown, what: string) => {
  if (error instanceof RuleError) return ruleErrorResponse(error);
  console.error(`Error ${what}:`, error);
  return internalError();
};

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

export const listPendingSalesForActor = async (
  db: PrismaClient,
  actor: Actor,
  status?: 'PENDING'
): Promise<ActionResponse<PendingSaleRecord[] | null>> => {
  try {
    const page = await listPendingSales(db, actor, { status }, { limit: SHOWN });
    return { status: 200, message: 'Ventas pendientes obtenidas', data: page.data };
  } catch (error) {
    return failure(error, 'listing pending sales');
  }
};

export const countPendingSalesForActor = async (
  db: PrismaClient,
  actor: Actor
): Promise<ActionResponse<number | null>> => {
  try {
    return { status: 200, message: 'Ventas por aprobar contadas', data: await countPendingSales(db, actor) };
  } catch (error) {
    return failure(error, 'counting pending sales');
  }
};

const decide = async (
  db: PrismaClient,
  actor: Actor,
  pendingSaleId: string,
  decision: (tx: Prisma.TransactionClient, actor: Actor, id: string) => Promise<unknown>,
  done: string
): Promise<ActionResponse<PendingSaleRecord | null>> => {
  const id = idSchema.safeParse(pendingSaleId);
  if (!id.success) return invalidInput('ID de venta pendiente es requerido');
  try {
    const pending = await db.$transaction(async (tx) => {
      await decision(tx, actor, id.data);
      const found = await findPendingSale(tx, actor, id.data);
      if (!found) throw new RuleError('NOT_FOUND', PENDING_SALE_NOT_FOUND_MESSAGE);
      return found;
    }, TRANSACTION_OPTIONS);
    return { status: 200, message: done, data: pending };
  } catch (error) {
    return failure(error, 'deciding on the pending sale');
  }
};

export const withdrawPendingSaleForActor = (db: PrismaClient, actor: Actor, id: string) =>
  decide(db, actor, id, withdrawPendingSale, 'Solicitud retirada: la venta quedó cancelada');

export const approvePendingSaleForActor = (db: PrismaClient, actor: Actor, id: string) =>
  decide(db, actor, id, approvePendingSale, 'Venta aprobada y registrada');

export const rejectPendingSaleForActor = (db: PrismaClient, actor: Actor, id: string) =>
  decide(db, actor, id, rejectPendingSale, 'Venta rechazada');
