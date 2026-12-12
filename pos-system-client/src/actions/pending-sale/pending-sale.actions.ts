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

export type PendingSaleView = Serialized<PendingSaleRecord>;

const OWNER_ONLY = { roles: ['OWNER'] } as const;

const internalError = () => ({ status: 500, message: 'Error interno del servidor', data: null }) as const;

const serialized = <T>(result: ActionResponse<T | null>): ActionResponse<Serialized<T> | null> => ({
  ...result,
  data: result.data === null ? null : serializeDecimals(result.data),
});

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

export const getPendingSales = async (): Promise<ActionResponse<PendingSaleView[] | null>> => {
  try {
    const actor = await requireActor();
    return serialized(await listPendingSalesForActor(prisma, actor));
  } catch (error) {
    return actorErrorResponse(error) ?? internalError();
  }
};

export const withdrawPendingSale = async (id: string): Promise<ActionResponse<PendingSaleView | null>> => {
  try {
    const actor = await requireActor();
    return serialized(await withdrawPendingSaleForActor(prisma, actor, id));
  } catch (error) {
    return actorErrorResponse(error) ?? internalError();
  }
};

export const getSalesToApprove = async (): Promise<ActionResponse<PendingSaleView[] | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    return serialized(await listPendingSalesForActor(prisma, actor, 'PENDING'));
  } catch (error) {
    return actorErrorResponse(error) ?? internalError();
  }
};

export const getSalesToApproveCount = async (): Promise<ActionResponse<number | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    return await countPendingSalesForActor(prisma, actor);
  } catch (error) {
    return actorErrorResponse(error) ?? internalError();
  }
};

export const approvePendingSale = async (id: string): Promise<ActionResponse<PendingSaleView | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    return serialized(await approvePendingSaleForActor(prisma, actor, id));
  } catch (error) {
    return actorErrorResponse(error) ?? internalError();
  }
};

export const rejectPendingSale = async (id: string): Promise<ActionResponse<PendingSaleView | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    return serialized(await rejectPendingSaleForActor(prisma, actor, id));
  } catch (error) {
    return actorErrorResponse(error) ?? internalError();
  }
};
