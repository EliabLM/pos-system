'use server';

import { addBusinessDays, endOfBusinessDay, startOfBusinessDay } from '@/lib/time';
import { TopProduct, ActionResponse } from '@/interfaces';
import { prisma } from '../utils';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { invalidInput, scopedStoreId } from '../common.schemas';
import { topProductsInputSchema } from './dashboard.schemas';
import { topProductsByRevenue } from '@pos/core/report-queries';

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
    const input = parsed.data;
    const scopedStore = scopedStoreId(actor, input.storeId);

    // Calculate date range based on period
    const today = new Date();
    let startDate: Date;
    const endDate: Date = endOfBusinessDay(today);

    switch (input.period) {
      case 'today':
        startDate = startOfBusinessDay(today);
        break;
      case 'week':
        startDate = startOfBusinessDay(addBusinessDays(today, -7));
        break;
      case 'month':
        startDate = startOfBusinessDay(addBusinessDays(today, -30));
        break;
      case 'year':
        startDate = startOfBusinessDay(addBusinessDays(today, -365));
        break;
      default:
        startDate = startOfBusinessDay(today);
    }

    // Ranking aggregated in the database: only the top `limit` products come back
    const { rows, totalRevenue } = await topProductsByRevenue(
      prisma,
      {
        organizationId: actor.organizationId,
        startDate,
        endDate,
        storeId: scopedStore,
      },
      input.limit
    );

    // If no sale items found, return empty array
    if (rows.length === 0) {
      return {
        status: 200,
        message: 'No se encontraron productos vendidos en el período seleccionado',
        data: [],
      };
    }

    const products = await prisma.product.findMany({
      where: { id: { in: rows.map((row) => row.productId) }, organizationId: actor.organizationId },
      select: {
        id: true,
        name: true,
        image: true,
        currentStock: true,
        category: { select: { name: true } },
        brand: { select: { name: true } },
      },
    });
    const productById = new Map(products.map((product) => [product.id, product]));

    const limitedProducts: TopProduct[] = rows.flatMap((row) => {
      const product = productById.get(row.productId);
      if (!product) return [];
      return [{
        productId: row.productId,
        productName: product.name,
        productImage: product.image,
        quantitySold: row.quantity,
        totalRevenue: row.revenue,
        numberOfSales: row.sales,
        percentageOfTotal:
          totalRevenue > 0 ? Number(((row.revenue / totalRevenue) * 100).toFixed(2)) : 0,
        categoryName: product.category?.name,
        brandName: product.brand?.name,
        currentStock: product.currentStock,
      }];
    });

    return {
      status: 200,
      message: 'Productos más vendidos obtenidos exitosamente',
      data: limitedProducts,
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
