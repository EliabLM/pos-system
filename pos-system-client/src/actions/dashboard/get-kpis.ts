'use server';

import { addBusinessDays, businessDayRange } from '@/lib/time';
import { DashboardKPIs, ActionResponse } from '@/interfaces';
import { prisma } from '../utils';
import { reportableSales } from '@pos/core/report-queries';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { invalidInput, scopedStoreId } from '../common.schemas';
import { dashboardStoreSchema } from './dashboard.schemas';
import { Prisma } from '@pos/core/prisma/client';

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
    const scopedStore = scopedStoreId(actor, store.data);

    // Today and yesterday as America/Bogota business days
    const now = new Date();
    const { gte: todayStart, lte: todayEnd } = businessDayRange(now);
    const { gte: yesterdayStart, lte: yesterdayEnd } = businessDayRange(
      addBusinessDays(now, -1)
    );

    // Base where clause for queries
    const baseWhereClause: Prisma.SaleWhereInput = {
      organizationId: actor.organizationId,
      ...reportableSales, // every sale but cancelled ones, as in the reports
    };

    if (scopedStore) {
      baseWhereClause.storeId = scopedStore;
    }

    // Create where clauses for today and yesterday
    const todayWhereClause: Prisma.SaleWhereInput = {
      ...baseWhereClause,
      saleDate: {
        gte: todayStart,
        lte: todayEnd,
      },
    };

    const yesterdayWhereClause: Prisma.SaleWhereInput = {
      ...baseWhereClause,
      saleDate: {
        gte: yesterdayStart,
        lte: yesterdayEnd,
      },
    };

    // Execute queries in parallel for performance
    const [todayStats, yesterdayStats] = await Promise.all([
      prisma.sale.aggregate({
        where: todayWhereClause,
        _count: { id: true },
        _sum: { total: true },
        _avg: { total: true },
      }),
      prisma.sale.aggregate({
        where: yesterdayWhereClause,
        _count: { id: true },
        _sum: { total: true },
        _avg: { total: true },
      }),
    ]);

    // Extract today's metrics
    const totalSales = Number(todayStats._sum.total ?? 0);
    const totalTransactions = todayStats._count.id;
    const averageTicket = Number(todayStats._avg.total ?? 0);

    // Extract yesterday's metrics
    const yesterdayTotalSales = Number(yesterdayStats._sum.total ?? 0);
    const yesterdayTotalTransactions = yesterdayStats._count.id;
    const yesterdayAverageTicket = Number(yesterdayStats._avg.total ?? 0);

    // Calculate percentage changes (handle division by zero)
    const salesChange = yesterdayTotalSales === 0
      ? (totalSales > 0 ? 100 : 0)
      : Number((((totalSales - yesterdayTotalSales) / yesterdayTotalSales) * 100).toFixed(2));

    const transactionsChange = yesterdayTotalTransactions === 0
      ? (totalTransactions > 0 ? 100 : 0)
      : Number((((totalTransactions - yesterdayTotalTransactions) / yesterdayTotalTransactions) * 100).toFixed(2));

    const averageTicketChange = yesterdayAverageTicket === 0
      ? (averageTicket > 0 ? 100 : 0)
      : Number((((averageTicket - yesterdayAverageTicket) / yesterdayAverageTicket) * 100).toFixed(2));

    // Build response data
    const kpiData: DashboardKPIs = {
      totalSales,
      totalRevenue: totalSales, // Alias for clarity
      totalTransactions,
      averageTicket,
      salesChange,
      transactionsChange,
      averageTicketChange,
    };

    return {
      status: 200,
      message: 'Indicadores del panel obtenidos exitosamente',
      data: kpiData,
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
