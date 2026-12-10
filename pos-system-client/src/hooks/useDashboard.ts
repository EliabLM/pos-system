import { useCallback, useSyncExternalStore } from 'react';
import { notifyManager, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  getDashboardKPIs,
  getSalesByPeriod,
  getTopProducts,
  getStockAlerts,
  getCashStatus,
} from '@/actions/dashboard';
import { liveQuery } from '@/lib/refresh';

/**
 * Hook para obtener los KPIs del dashboard (métricas principales)
 *
 * @param organizationId - Organización del usuario: solo clave de caché y habilita la consulta (el servidor usa la de la sesión)
 * @param storeId - ID de la tienda (opcional)
 * @returns Query con datos de KPIs del dashboard
 */
export function useKPIs(organizationId?: string, storeId?: string | null) {
  return useQuery({
    queryKey: ['dashboard', 'kpis', organizationId, storeId],
    queryFn: async () => {
      if (!organizationId) {
        throw new Error('Falta la organización');
      }
      const response = await getDashboardKPIs(storeId);
      if (response.status !== 200) {
        throw new Error(response.message);
      }
      return response.data;
    },
    enabled: !!organizationId,
    ...liveQuery('dashboard'),
  });
}

/**
 * Hook para obtener las ventas agrupadas por periodo
 *
 * @param organizationId - Organización del usuario: solo clave de caché y habilita la consulta (el servidor usa la de la sesión)
 * @param period - Periodo de agrupación ('day' | 'week' | 'month' | 'year')
 * @param storeId - ID de la tienda (opcional)
 * @param referenceDate - Fecha de referencia en formato ISO (opcional)
 * @returns Query con array de ventas por periodo
 */
export function useSalesByPeriod(
  organizationId?: string,
  period: 'day' | 'week' | 'month' | 'year' = 'week',
  storeId?: string | null,
  referenceDate?: string
) {
  return useQuery({
    queryKey: ['dashboard', 'sales-by-period', organizationId, period, storeId, referenceDate],
    queryFn: async () => {
      if (!organizationId) {
        throw new Error('Falta la organización');
      }
      const response = await getSalesByPeriod(period, storeId, referenceDate);
      if (response.status !== 200) {
        throw new Error(response.message);
      }
      return response.data;
    },
    enabled: !!organizationId,
    ...liveQuery('dashboard'),
  });
}

/**
 * Hook para obtener los productos más vendidos
 *
 * @param organizationId - Organización del usuario: solo clave de caché y habilita la consulta (el servidor usa la de la sesión)
 * @param period - Periodo de análisis ('today' | 'week' | 'month' | 'year')
 * @param storeId - ID de la tienda (opcional)
 * @param limit - Número máximo de productos a retornar (default: 10)
 * @returns Query con array de productos más vendidos
 */
export function useTopProducts(
  organizationId?: string,
  period: 'today' | 'week' | 'month' | 'year' = 'week',
  storeId?: string | null,
  limit: number = 10
) {
  return useQuery({
    queryKey: ['dashboard', 'top-products', organizationId, period, storeId, limit],
    queryFn: async () => {
      if (!organizationId) {
        throw new Error('Falta la organización');
      }
      const response = await getTopProducts(period, storeId, limit);
      if (response.status !== 200) {
        throw new Error(response.message);
      }
      return response.data;
    },
    enabled: !!organizationId,
    ...liveQuery('dashboard'),
  });
}

/**
 * Hook para obtener alertas de stock bajo
 *
 * @param organizationId - Organización del usuario: solo clave de caché y habilita la consulta (el servidor usa la de la sesión)
 * @param storeId - ID de la tienda (opcional)
 * @returns Query con array de alertas de productos con stock bajo
 */
export function useStockAlerts(organizationId?: string, storeId?: string | null) {
  return useQuery({
    queryKey: ['dashboard', 'stock-alerts', organizationId, storeId],
    queryFn: async () => {
      if (!organizationId) {
        throw new Error('Falta la organización');
      }
      const response = await getStockAlerts(storeId);
      if (response.status !== 200) {
        throw new Error(response.message);
      }
      return response.data;
    },
    enabled: !!organizationId,
    ...liveQuery('dashboard'),
  });
}

/**
 * Hook para obtener los cobros del día (ingresos por método de pago)
 *
 * @param organizationId - Organización del usuario: solo clave de caché y habilita la consulta (el servidor usa la de la sesión)
 * @param storeId - ID de la tienda (opcional)
 * @param date - Fecha en formato ISO (opcional, default: hoy)
 * @returns Query con array de cobros por método de pago
 */
export function useCashStatus(
  organizationId?: string,
  storeId?: string | null,
  date?: string
) {
  return useQuery({
    queryKey: ['dashboard', 'cash-status', organizationId, storeId, date],
    queryFn: async () => {
      if (!organizationId) {
        throw new Error('Falta la organización');
      }
      const response = await getCashStatus(storeId, date);
      if (response.status !== 200) {
        throw new Error(response.message);
      }
      return response.data;
    },
    enabled: !!organizationId,
    ...liveQuery('dashboard'),
  });
}

/**
 * When the data on screen was fetched: the oldest among the dashboard queries in
 * use, so one that stops refreshing is not hidden by the others. 0 while none has data.
 */
export function useDashboardUpdatedAt(): number {
  const cache = useQueryClient().getQueryCache();
  return useSyncExternalStore(
    useCallback(
      (onChange: () => void) => cache.subscribe(notifyManager.batchCalls(onChange)),
      [cache]
    ),
    () => {
      const times = cache
        .findAll({ queryKey: ['dashboard'], type: 'active' })
        .map((query) => query.state.dataUpdatedAt)
        .filter((time) => time > 0);
      return times.length > 0 ? Math.min(...times) : 0;
    },
    () => 0
  );
}

/**
 * Hook de utilidad para invalidar todas las queries del dashboard
 *
 * @returns Función para invalidar queries del dashboard
 */
export function useInvalidateDashboard() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: ['dashboard'] });
}
