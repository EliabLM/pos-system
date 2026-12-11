'use server';

import { DashboardKPIs, ActionResponse } from '@/interfaces';
import { getDashboardKpis } from '@pos/core/dashboard';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { invalidInput } from '../common.schemas';
import { prisma } from '../utils';
import { dashboardStoreSchema } from './dashboard.schemas';

/**
 * Calculates dashboard KPIs comparing today's sales with yesterday's.
 *
 * Any member can read it. The organization comes from the session; an ADMIN
 * bound to a store only sees that store, whatever `storeId` says.
 *
 * @param storeId - Optional store filter (ignored for an ADMIN bound to a store)
 * @returns ActionResponse with DashboardKPIs data
 */
export const getDashboardKPIs = async (
  storeId?: string | null
): Promise<ActionResponse<DashboardKPIs>> => {
  try {
    const actor = await requireActor();
    const store = dashboardStoreSchema.safeParse(storeId);
    if (!store.success) return invalidInput('Tienda inválida');

    const { today, change } = await getDashboardKpis(prisma, actor, { storeId: store.data });

    return {
      status: 200,
      message: 'Indicadores del panel obtenidos exitosamente',
      data: {
        totalSales: today.revenue,
        totalRevenue: today.revenue, // Alias for clarity
        totalTransactions: today.salesCount,
        averageTicket: today.averageTicket,
        salesChange: change.revenue,
        transactionsChange: change.salesCount,
        averageTicketChange: change.averageTicket,
      },
    };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    console.error('Error fetching dashboard KPIs:', error);
    return {
      status: 500,
      message: 'Error interno del servidor',
      data: null,
    };
  }
};
