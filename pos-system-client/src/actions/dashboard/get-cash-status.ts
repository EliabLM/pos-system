'use server';

import { CashStatus, ActionResponse } from '@/interfaces';
import { getDashboardCashStatus } from '@pos/core/dashboard';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { invalidInput } from '../common.schemas';
import { prisma } from '../utils';
import { cashStatusInputSchema } from './dashboard.schemas';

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
