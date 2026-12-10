'use server';

import { deleteCategory } from '@pos/core/catalog-writes';
import { MembershipRole } from '@pos/core/prisma/client';
import { ActionResponse } from '@/interfaces';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { prisma } from '../utils';
import { idSchema, internalError, invalidInput } from '../common.schemas';
import { ruleResponse } from '../transaction-errors';

export const softDeleteCategory = async (categoryId: string): Promise<ActionResponse> => {
  try {
    const actor = await requireActor({ roles: [MembershipRole.OWNER] });
    const id = idSchema.safeParse(categoryId);
    if (!id.success) return invalidInput('ID de la categoría es requerido');

    await deleteCategory(prisma, actor, id.data);

    return { status: 200, message: 'Categoría eliminada (soft) exitosamente', data: null };
  } catch (error) {
    const refused = actorErrorResponse(error) ?? ruleResponse(error);
    if (refused) return refused;
    console.error('Error deleting category:', error);
    return internalError();
  }
};
