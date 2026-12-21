'use server';

import { ActionResponse, BelowCostSummary } from '@/interfaces';
import { MembershipRole } from '@pos/core/prisma/client';
import { findBelowCostProducts } from '@pos/core/products';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { internalError } from '../common.schemas';
import { prisma } from '../utils';

const CARD_LIMIT = 5;

export const getBelowCost = async (): Promise<ActionResponse<BelowCostSummary>> => {
  try {
    const actor = await requireActor({ roles: [MembershipRole.OWNER] });
    const products = await findBelowCostProducts(prisma, actor);

    return {
      status: 200,
      message: 'Productos bajo el costo obtenidos exitosamente',
      data: { total: products.length, products: products.slice(0, CARD_LIMIT) },
    };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    console.error('Error fetching below cost products:', error);
    return internalError();
  }
};
