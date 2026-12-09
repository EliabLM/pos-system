'use server';

import { findCategories } from '@pos/core/catalogs';
import { Category } from '@pos/core/prisma/client';
import { ActionResponse } from '@/interfaces';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { prisma } from '../utils';

/** Categories of the actor's organization. Any member can read them. */
export const getCategories = async (isActive?: boolean): Promise<ActionResponse<Category[] | null>> => {
  try {
    const actor = await requireActor();

    const status = typeof isActive === 'boolean' ? (isActive ? 'active' : 'inactive') : 'all';
    const categories = await findCategories(prisma, actor, { status });

    return { status: 200, message: 'Categorías obtenidas exitosamente', data: categories };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    console.error('Error fetching categories:', error);
    return { status: 500, message: 'Error interno del servidor al obtener las categorías', data: null };
  }
};
