'use server';

import { updateCategory as updateCategoryInCore } from '@pos/core/catalog-writes';
import { Category, MembershipRole } from '@pos/core/prisma/client';
import { ActionResponse } from '@/interfaces';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { prisma } from '../utils';
import { firstIssue, idSchema, internalError, invalidInput } from '../common.schemas';
import { ruleResponse } from '../transaction-errors';
import { updateCategoryInputSchema, type UpdateCategoryInput } from './category.schemas';

export const updateCategory = async (
  categoryId: string,
  input: UpdateCategoryInput
): Promise<ActionResponse<Category | null>> => {
  try {
    const actor = await requireActor({ roles: [MembershipRole.OWNER] });
    const id = idSchema.safeParse(categoryId);
    if (!id.success) return invalidInput('ID de la categoría es requerido');
    const parsed = updateCategoryInputSchema.safeParse(input);
    if (!parsed.success) return invalidInput(firstIssue(parsed.error));

    const updatedCategory = await updateCategoryInCore(prisma, actor, id.data, parsed.data);

    return { status: 200, message: 'Categoría actualizada exitosamente', data: updatedCategory };
  } catch (error) {
    const refused = actorErrorResponse(error) ?? ruleResponse(error);
    if (refused) return refused;
    console.error('Error updating category:', error);
    return internalError();
  }
};
