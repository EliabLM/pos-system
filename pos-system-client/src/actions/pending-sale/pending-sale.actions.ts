'use server';

import type { PendingSaleRecord } from '@pos/core/pending-sales';
import { ActionResponse, Serialized } from '@/interfaces';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { prisma, serializeDecimals } from '../utils';
import type { CreateSaleInput } from '../sale/sale.schemas';
import {
  approvePendingSaleForActor,
  countPendingSalesForActor,
  listPendingSalesForActor,
  rejectPendingSaleForActor,
  requestApprovalForActor,
  withdrawPendingSaleForActor,
} from './pending-sale-transaction';

/** A venta pendiente de aprobación as the browser receives it. */
export type PendingSaleView = Serialized<PendingSaleRecord>;

const OWNER_ONLY = { roles: ['OWNER'] } as const;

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

/** The sales waiting for the owner: the bandeja «Ventas por aprobar» (#327). */
export const getSalesToApprove = async (): Promise<ActionResponse<PendingSaleView[] | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    return serialized(await listPendingSalesForActor(prisma, actor, 'PENDING'));
  } catch (error) {
    return actorErrorResponse(error) ?? internalError();
  }
};

/** How many sales wait for the owner: the counter of the menu. */
export const getSalesToApproveCount = async (): Promise<ActionResponse<number | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    return await countPendingSalesForActor(prisma, actor);
  } catch (error) {
    return actorErrorResponse(error) ?? internalError();
  }
};

/** The owner approves a pending sale. */
export const approvePendingSale = async (id: string): Promise<ActionResponse<PendingSaleView | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    return serialized(await approvePendingSaleForActor(prisma, actor, id));
  } catch (error) {
    return actorErrorResponse(error) ?? internalError();
  }
};

/** The owner rejects a pending sale. */
export const rejectPendingSale = async (id: string): Promise<ActionResponse<PendingSaleView | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    return serialized(await rejectPendingSaleForActor(prisma, actor, id));
  } catch (error) {
    return actorErrorResponse(error) ?? internalError();
  }
};
