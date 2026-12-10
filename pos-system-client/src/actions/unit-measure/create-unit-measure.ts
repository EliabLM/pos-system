'use server';

import { createUnitMeasure as createUnitMeasureInCore } from '@pos/core/catalog-writes';
import { MembershipRole, UnitMeasure } from '@pos/core/prisma/client';
import { ActionResponse } from '@/interfaces';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { prisma } from '../utils';
import { firstIssue, invalidInput } from '../common.schemas';
import { ruleResponse } from '../transaction-errors';
import { createUnitMeasureInputSchema, type CreateUnitMeasureInput } from './unit-measure.schemas';

export const createUnitMeasure = async (
  input: CreateUnitMeasureInput
): Promise<ActionResponse<UnitMeasure | null>> => {
  try {
    const actor = await requireActor({ roles: [MembershipRole.OWNER] });
    const parsed = createUnitMeasureInputSchema.safeParse(input);
    if (!parsed.success) return invalidInput(firstIssue(parsed.error));
    const newUnitMeasure = await createUnitMeasureInCore(prisma, actor, parsed.data);

    return { status: 201, message: 'Unidad de medida creada exitosamente', data: newUnitMeasure };
  } catch (error) {
    const refused = actorErrorResponse(error) ?? ruleResponse(error);
    if (refused) return refused;
    console.error('Error creating unit measure:', error);
    return { status: 500, message: 'Error interno del servidor al crear la unidad de medida', data: null };
  }
};
