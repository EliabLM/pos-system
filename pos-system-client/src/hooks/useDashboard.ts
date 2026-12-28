import { useCallback, useSyncExternalStore } from 'react';
import { keepPreviousData, notifyManager, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api/client';
import { callApi } from '@/lib/api/call';
import {
  BELOW_COST_MAX_PAGES,
  BELOW_COST_PAGE_SIZE,
  toBelowCostSummary,
  toWebCashStatus,
  toWebKpis,
  toWebSalesByPeriod,
  toWebStockAlerts,
  toWebTopProducts,
} from '@/lib/api/dashboard';
import { liveQuery } from '@/lib/refresh';

const storeScope = (storeId?: string | null) => (storeId ? { storeId } : {});

const belowCostPage = (cursor: string | undefined) =>
  callApi(
    api.GET('/api/v1/products', {
      params: { query: { belowCost: 'true', limit: BELOW_COST_PAGE_SIZE, ...(cursor && { cursor }) } },
    })
  );

export function useKPIs(organizationId?: string, storeId?: string | null) {
  return useQuery({
    queryKey: ['dashboard', 'kpis', organizationId, storeId],
    queryFn: async () => {
      if (!organizationId) {
        throw new Error('Falta la organización');
      }
      return toWebKpis(
        await callApi(api.GET('/api/v1/dashboard/kpis', { params: { query: storeScope(storeId) } }))
      );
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
      return toWebSalesByPeriod(
        await callApi(
          api.GET('/api/v1/dashboard/sales-by-period', {
            params: {
              query: { period, ...storeScope(storeId), ...(referenceDate && { date: referenceDate }) },
            },
          })
        )
      );
    },
    enabled: !!organizationId,
    ...liveQuery('dashboard'),
  });
}

export function useTopProducts(
  organizationId?: string,
  period: 'today' | 'week' | 'month' | 'year' = 'week',
  storeId?: string | null,
  limit: number = 10,
  visible: boolean = true
) {
  return useQuery({
    placeholderData: keepPreviousData,
    queryKey: ['dashboard', 'top-products', organizationId, period, storeId, limit],
    queryFn: async () => {
      if (!organizationId) {
        throw new Error('Falta la organización');
      }
      return toWebTopProducts(
        await callApi(
          api.GET('/api/v1/dashboard/top-products', {
            params: { query: { period, limit, ...storeScope(storeId) } },
          })
        )
      );
    },
    enabled: !!organizationId && visible,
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
      return toWebStockAlerts(
        await callApi(api.GET('/api/v1/dashboard/stock-alerts', { params: { query: storeScope(storeId) } }))
      );
    },
    enabled: !!organizationId,
    ...liveQuery('dashboard'),
  });
}

export function useBelowCost(organizationId: string, enabled: boolean) {
  return useQuery({
    queryKey: ['dashboard', 'below-cost', organizationId],
    queryFn: async () => {
      const rows: Awaited<ReturnType<typeof belowCostPage>>['data'] = [];
      let cursor: string | undefined;
      for (let page = 0; page < BELOW_COST_MAX_PAGES; page += 1) {
        const result = await belowCostPage(cursor);
        rows.push(...result.data);
        if (!result.pageInfo.nextCursor) break;
        cursor = result.pageInfo.nextCursor;
      }
      return toBelowCostSummary(rows);
    },
    enabled: enabled && !!organizationId,
    ...liveQuery('dashboard'),
  });
}

export function useCashStatus(
  organizationId?: string,
  storeId?: string | null,
  date?: string,
  visible: boolean = true
) {
  return useQuery({
    queryKey: ['dashboard', 'cash-status', organizationId, storeId, date],
    queryFn: async () => {
      if (!organizationId) {
        throw new Error('Falta la organización');
      }
      return toWebCashStatus(
        await callApi(
          api.GET('/api/v1/dashboard/cash-status', {
            params: { query: { ...storeScope(storeId), ...(date && { date }) } },
          })
        )
      );
    },
    enabled: !!organizationId && visible,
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
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
      queryClient.invalidateQueries({
        queryKey: ['sales'],
        predicate: (query) => query.queryKey[2] === 'accounts-receivable',
      }),
    ]);
}
