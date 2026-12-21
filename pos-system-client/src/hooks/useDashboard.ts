import { useCallback, useSyncExternalStore } from 'react';
import { keepPreviousData, notifyManager, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  getDashboardKPIs,
  getSalesByPeriod,
  getTopProducts,
  getStockAlerts,
  getCashStatus,
  getBelowCost,
} from '@/actions/dashboard';
import { liveQuery } from '@/lib/refresh';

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

export function useTopProducts(
  organizationId?: string,
  period: 'today' | 'week' | 'month' | 'year' = 'week',
  storeId?: string | null,
  limit: number = 10
) {
  return useQuery({
    placeholderData: keepPreviousData,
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

export function useBelowCost(organizationId: string, enabled: boolean) {
  return useQuery({
    queryKey: ['dashboard', 'below-cost', organizationId],
    queryFn: async () => {
      const response = await getBelowCost();
      if (response.status !== 200) {
        throw new Error(response.message);
      }
      return response.data;
    },
    enabled: enabled && !!organizationId,
    ...liveQuery('dashboard'),
  });
}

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

export function useInvalidateDashboard() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: ['dashboard'] });
}
