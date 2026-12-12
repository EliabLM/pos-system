'use server';

import { SalesByPeriod, ActionResponse } from '@/interfaces';
import { getDashboardSalesByPeriod } from '@pos/core/dashboard';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { invalidInput } from '../common.schemas';
import { prisma } from '../utils';
import { salesByPeriodInputSchema } from './dashboard.schemas';

export const getSalesByPeriod = async (
  period: 'day' | 'week' | 'month' | 'year',
  storeId?: string | null,
  referenceDate?: string
): Promise<ActionResponse<SalesByPeriod[]>> => {
  try {
    const actor = await requireActor();
    const parsed = salesByPeriodInputSchema.safeParse({ period, storeId, referenceDate });
    if (!parsed.success) {
      return invalidInput('Periodo, tienda o fecha inválidos. Use day, week, month o year y fechas ISO (YYYY-MM-DD)');
    }

    const buckets = await getDashboardSalesByPeriod(prisma, actor, parsed.data);

    return {
      status: 200,
      message: `Ventas agrupadas por ${period} obtenidas exitosamente`,
      data: buckets.map((bucket) => ({
        date: bucket.period,
        sales: bucket.revenue,
        transactions: bucket.salesCount,
        averageTicket: bucket.averageTicket,
      })),
    };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    console.error('Error fetching sales by period:', error);
    return {
      status: 500,
      message: 'Error interno del servidor',
      data: null,
    };
  }
};
