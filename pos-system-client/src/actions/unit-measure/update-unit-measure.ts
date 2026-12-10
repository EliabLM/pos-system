'use server';

import { updateUnitMeasure as updateUnitMeasureInCore } from '@pos/core/catalog-writes';
import { MembershipRole, UnitMeasure } from '@pos/core/prisma/client';
import { ActionResponse } from '@/interfaces';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { prisma } from '../utils';
import { firstIssue, idSchema, invalidInput } from '../common.schemas';
import { ruleResponse } from '../transaction-errors';
import { updateUnitMeasureInputSchema, type UpdateUnitMeasureInput } from './unit-measure.schemas';

/** Updates a unit measure of the actor's organization. OWNER only. */
export const updateUnitMeasure = async (
  unitMeasureId: string,
  input: UpdateUnitMeasureInput
): Promise<ActionResponse<UnitMeasure | null>> => {
  try {
    const actor = await requireActor({ roles: [MembershipRole.OWNER] });
    const id = idSchema.safeParse(unitMeasureId);
    if (!id.success) return invalidInput('ID de la unidad de medida es requerido');
    const parsed = updateUnitMeasureInputSchema.safeParse(input);
    if (!parsed.success) return invalidInput(firstIssue(parsed.error));
    const updatedUnitMeasure = await updateUnitMeasureInCore(prisma, actor, id.data, parsed.data);

    return { status: 200, message: 'Unidad de medida actualizada exitosamente', data: updatedUnitMeasure };
  } catch (error) {
    const refused = actorErrorResponse(error) ?? ruleResponse(error);
    if (refused) return refused;
    console.error('Error updating unit measure:', error);
    return { status: 500, message: 'Error al actualizar la unidad de medida', data: null };
  }
};
