'use server';

import { CashStatus, ActionResponse } from '@/interfaces';
import { getDashboardCashStatus } from '@pos/core/dashboard';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { invalidInput } from '../common.schemas';
import { prisma } from '../utils';
import { cashStatusInputSchema } from './dashboard.schemas';

/**
 * Calculates cash register status by payment method for a specific date.
 *
 * Groups the money collected that day (by payment date) per payment method and calculates:
 * - Total amount collected per method
 * - Number of payment transactions per method
 * - Percentage of total cash per method
 * - Average transaction amount per method
 *
 * Any member can read it; the organization comes from the session and a
 * ADMIN bound to a store only sees that store.
 *
 * @param storeId - Optional store ID to filter sales by specific store
 * @param date - ISO date string (YYYY-MM-DD), defaults to today
 * @returns ActionResponse with CashStatus[] sorted by totalAmount DESC
 */
export const getCashStatus = async (
  storeId?: string | null,
  date?: string
): Promise<ActionResponse<CashStatus[]>> => {
  try {
    const actor = await requireActor();
    const parsed = cashStatusInputSchema.safeParse({ storeId, date });
    if (!parsed.success) return invalidInput('Tienda o fecha inválidas. Use formato ISO (YYYY-MM-DD)');

    const { rows } = await getDashboardCashStatus(prisma, actor, parsed.data);

    return {
      status: 200,
      message:
        rows.length === 0
          ? 'No se encontraron pagos para la fecha especificada'
          : 'Estado de caja obtenido exitosamente',
      data: rows,
    };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    console.error('Error fetching cash status:', error);
    return {
      status: 500,
      message: 'Error interno del servidor',
      data: null,
    };
  }
};
