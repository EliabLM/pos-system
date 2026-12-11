'use server';

import { TopProduct, ActionResponse } from '@/interfaces';
import { getDashboardTopProducts } from '@pos/core/dashboard';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { invalidInput } from '../common.schemas';
import { prisma } from '../utils';
import { topProductsInputSchema } from './dashboard.schemas';

/**
 * Retrieves the best-selling products with detailed metrics for a given period.
 *
 * Any member can read it; the organization comes from the session and a
 * ADMIN bound to a store only sees that store.
 *
 * @param period - Time period for analysis ('today', 'week', 'month', 'year')
 * @param storeId - Optional store ID to filter sales by specific store
 * @param limit - Maximum number of top products to return (1-100, default: 10)
 * @returns ActionResponse with TopProduct[] data sorted by revenue
 */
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
