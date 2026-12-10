'use server';

import type { PendingSaleRecord } from '@pos/core/pending-sales';
import { ActionResponse, Serialized } from '@/interfaces';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { prisma, serializeDecimals } from '../utils';
import type { CreateSaleInput } from '../sale/sale.schemas';
import {
  listPendingSalesForActor,
  requestApprovalForActor,
  withdrawPendingSaleForActor,
} from './pending-sale-transaction';

/** A venta pendiente de aprobación as the browser receives it. */
export type PendingSaleView = Serialized<PendingSaleRecord>;

const internalError = () => ({ status: 500, message: 'Error interno del servidor', data: null }) as const;

const serialized = <T>(result: ActionResponse<T | null>): ActionResponse<Serialized<T> | null> => ({
  ...result,
  data: result.data === null ? null : serializeDecimals(result.data),
});

/** An ADMIN short of stock sends the sale for the owner's approval (#326). */
export const requestSaleApproval = async (
  input: CreateSaleInput
): Promise<ActionResponse<PendingSaleView | null>> => {
  try {
    const actor = await requireActor();
    return serialized(await requestApprovalForActor(prisma, actor, input));
  } catch (error) {
    return actorErrorResponse(error) ?? internalError();
  }
};

/** The latest pending sales: an ADMIN's own, every one for the OWNER. */
export const getPendingSales = async (): Promise<ActionResponse<PendingSaleView[] | null>> => {
  try {
    const actor = await requireActor();
    return serialized(await listPendingSalesForActor(prisma, actor));
  } catch (error) {
    return actorErrorResponse(error) ?? internalError();
  }
};

/** Whoever asked for the approval withdraws it while it waits. */
export const withdrawPendingSale = async (id: string): Promise<ActionResponse<PendingSaleView | null>> => {
  try {
    const actor = await requireActor();
    return serialized(await withdrawPendingSaleForActor(prisma, actor, id));
  } catch (error) {
    return actorErrorResponse(error) ?? internalError();
  }
};
