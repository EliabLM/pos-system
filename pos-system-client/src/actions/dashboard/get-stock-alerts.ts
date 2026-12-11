'use server';

import { StockAlert, ActionResponse } from '@/interfaces';
import { getDashboardStockAlerts } from '@pos/core/dashboard';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { invalidInput } from '../common.schemas';
import { prisma } from '../utils';
import { dashboardStoreSchema } from './dashboard.schemas';

/**
 * Retrieves products with low stock and calculates urgency metrics.
 *
 * Analyzes products where currentStock <= minStock and calculates:
 * - Stock deficit and percentage remaining
 * - Daily sales average (last 30 days)
 * - Estimated days until stockout (undefined if no sales history)
 * - Severity level (critical, warning, info)
 *
 * Any member can read it; the organization comes from the session and a
 * ADMIN bound to a store only sees that store.
 *
 * @param storeId - Optional store ID to filter sales data (for predictions)
 * @returns ActionResponse with StockAlert[] data sorted by severity and stock level
 */
export const getStockAlerts = async (
  storeId?: string | null
): Promise<ActionResponse<StockAlert[]>> => {
  try {
    const actor = await requireActor();
    const store = dashboardStoreSchema.safeParse(storeId);
    if (!store.success) return invalidInput('Tienda inválida');

    const alerts = await getDashboardStockAlerts(prisma, actor, { storeId: store.data });

    return {
      status: 200,
      message: alerts.length === 0 ? 'No hay productos con stock bajo' : 'Alertas de stock obtenidas exitosamente',
      data: alerts.map(({ daysUntilStockout, categoryName, brandName, ...alert }) => ({
        ...alert,
        ...(daysUntilStockout !== null && { daysUntilStockout }),
        categoryName: categoryName ?? undefined,
        brandName: brandName ?? undefined,
      })),
    };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    console.error('Error fetching stock alerts:', error);
    return {
      status: 500,
      message: 'Error interno del servidor',
      data: null,
    };
  }
};
