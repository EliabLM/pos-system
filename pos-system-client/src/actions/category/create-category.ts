'use server';

import { createCategory as createCategoryInCore } from '@pos/core/catalog-writes';
import { Category, MembershipRole } from '@pos/core/prisma/client';
import { ActionResponse } from '@/interfaces';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { prisma } from '../utils';
import { firstIssue, invalidInput } from '../common.schemas';
import { ruleResponse } from '../transaction-errors';
import { createCategoryInputSchema, type CreateCategoryInput } from './category.schemas';

export const createCategory = async (
  input: CreateCategoryInput
): Promise<ActionResponse<Category | null>> => {
  try {
    const actor = await requireActor({ roles: [MembershipRole.OWNER] });
    const parsed = createCategoryInputSchema.safeParse(input);
    if (!parsed.success) return invalidInput(firstIssue(parsed.error));

    const newCategory = await createCategoryInCore(prisma, actor, parsed.data);

    return { status: 201, message: 'Categoría creada exitosamente', data: newCategory };
  } catch (error) {
    const refused = actorErrorResponse(error) ?? ruleResponse(error);
    if (refused) return refused;
    console.error('Error creating category:', error);
    return { status: 500, message: 'Error interno del servidor al crear la categoría', data: null };
  }
};
