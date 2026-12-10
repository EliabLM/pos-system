'use server';

import { findUnitMeasures } from '@pos/core/catalogs';
import { UnitMeasure } from '@pos/core/prisma/client';
import { ActionResponse } from '@/interfaces';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { prisma } from '../utils';

/** Unit measures of the actor's organization. Any member can read them. */
export const getUnitMeasures = async (isActive?: boolean): Promise<ActionResponse<UnitMeasure[] | null>> => {
  try {
    const actor = await requireActor();

    const status = typeof isActive === 'boolean' ? (isActive ? 'active' : 'inactive') : 'all';
    const unitMeasures = await findUnitMeasures(prisma, actor, { status });

    return { status: 200, message: 'Unidades de medida obtenidas exitosamente', data: unitMeasures };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    console.error('Error fetching unit measures:', error);
    return { status: 500, message: 'Error interno del servidor al obtener las unidades de medida', data: null };
  }
};
