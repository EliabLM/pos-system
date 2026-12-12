'use server';

import { TopProduct, ActionResponse } from '@/interfaces';
import { getDashboardTopProducts } from '@pos/core/dashboard';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { invalidInput } from '../common.schemas';
import { prisma } from '../utils';
import { topProductsInputSchema } from './dashboard.schemas';

export const getTopProducts = async (
  period: 'today' | 'week' | 'month' | 'year',
  storeId?: string | null,
  limit: number = 10
): Promise<ActionResponse<TopProduct[]>> => {
  try {
    const actor = await requireActor();
    const parsed = topProductsInputSchema.safeParse({ period, storeId, limit });
    if (!parsed.success) return invalidInput('Periodo, tienda o límite inválidos');

    const products = await getDashboardTopProducts(prisma, actor, parsed.data);

    return {
      status: 200,
      message:
        products.length === 0
          ? 'No se encontraron productos vendidos en el período seleccionado'
          : 'Productos más vendidos obtenidos exitosamente',
      data: products.map(({ categoryName, brandName, ...product }) => ({
        ...product,
        categoryName: categoryName ?? undefined,
        brandName: brandName ?? undefined,
      })),
    };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    console.error('Error fetching top products:', error);
    return {
      status: 500,
      message: 'Error interno del servidor',
      data: null,
    };
  }
};
