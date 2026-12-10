'use server';

import { deleteUnitMeasure } from '@pos/core/catalog-writes';
import { MembershipRole, UnitMeasure } from '@pos/core/prisma/client';
import { ActionResponse } from '@/interfaces';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { prisma } from '../utils';
import { idSchema, invalidInput } from '../common.schemas';
import { ruleResponse } from '../transaction-errors';

/** Soft deletes an unused unit measure of the actor's organization. OWNER only. */
export const softDeleteUnitMeasure = async (
  unitMeasureId: string
): Promise<ActionResponse<UnitMeasure | null>> => {
  try {
    const actor = await requireActor({ roles: [MembershipRole.OWNER] });
    const id = idSchema.safeParse(unitMeasureId);
    if (!id.success) return invalidInput('ID de la unidad de medida es requerido');
    const deletedUnitMeasure = await deleteUnitMeasure(prisma, actor, id.data);

    return { status: 200, message: 'Unidad de medida eliminada exitosamente', data: deletedUnitMeasure };
  } catch (error) {
    const refused = actorErrorResponse(error) ?? ruleResponse(error);
    if (refused) return refused;
    console.error('Error deleting unit measure:', error);
    return { status: 500, message: 'Error al eliminar la unidad de medida', data: null };
  }
};
