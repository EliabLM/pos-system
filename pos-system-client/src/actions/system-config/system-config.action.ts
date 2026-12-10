'use server';

import { getBusinessType as readBusinessType } from '@pos/core/business-config';
import { ActionResponse } from '@/interfaces';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { prisma } from '../utils';
import { internalError } from '../common.schemas';
import type { BusinessType } from './system-config.schemas';

const handleError = (error: unknown, context: string) => {
  const denied = actorErrorResponse(error);
  if (denied) return denied;
  console.error(`Error ${context}:`, error);
  return internalError();
};

// Business type of the actor's organization (any member: sales and products depend on it)
export async function getBusinessType(): Promise<ActionResponse<BusinessType | null>> {
  try {
    const actor = await requireActor();

    return {
      status: 200,
      message: 'Tipo de negocio obtenido exitosamente',
      data: await readBusinessType(prisma, actor),
    };
  } catch (error) {
    return handleError(error, 'fetching business type');
  }
}
