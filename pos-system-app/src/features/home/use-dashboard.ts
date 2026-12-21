import { unwrap } from '@pos/api-client';
import { useQuery } from '@tanstack/react-query';

import { api, queryClient } from '@/features/session/app-session';
import { axisLabelOf, type Period } from './periods';

const KEY = ['dashboard'];

const samePeriodStore = <T>(storeId: string | null) =>
  (previous: T | undefined, previousQuery?: { queryKey: readonly unknown[] }) =>
    previousQuery?.queryKey.at(-1) === storeId ? previous : undefined;

const params = (storeId: string | null) => ({ query: storeId ? { storeId } : {} });

export const useKpis = (storeId: string | null) =>
  useQuery({
    queryKey: [...KEY, 'kpis', storeId],
    queryFn: () => unwrap(api.GET('/api/v1/dashboard/kpis', { params: params(storeId) })),
  });

export const useStockAlerts = (storeId: string | null) =>
  useQuery({
    queryKey: [...KEY, 'stock-alerts', storeId],
    queryFn: async () =>
      (await unwrap(api.GET('/api/v1/dashboard/stock-alerts', { params: params(storeId) }))).data,
  });

export const BELOW_COST_LIMIT = 100;

export const useBelowCost = (enabled: boolean) =>
  useQuery({
    queryKey: [...KEY, 'below-cost'],
    enabled,
    queryFn: async () => {
      const page = await unwrap(
        api.GET('/api/v1/products', { params: { query: { belowCost: 'true', limit: BELOW_COST_LIMIT } } }),
      );
      return { products: page.data, complete: page.pageInfo.nextCursor === null };
    },
  });

export const useSalesByPeriod = (period: Period, storeId: string | null) =>
  useQuery({
    queryKey: [...KEY, 'sales-by-period', period, storeId],
    queryFn: async () =>
      (await unwrap(api.GET('/api/v1/dashboard/sales-by-period', { params: { query: { period, ...(storeId && { storeId }) } } }))).data.map(
        (point) => ({ label: axisLabelOf(period, point.period), value: point.revenue }),
      ),
    placeholderData: samePeriodStore(storeId),
  });

export const useTopProducts = (period: Period, storeId: string | null) =>
  useQuery({
    queryKey: [...KEY, 'top-products', period, storeId],
    queryFn: async () =>
      (
        await unwrap(
          api.GET('/api/v1/dashboard/top-products', {
            params: { query: { period: period === 'day' ? 'today' : period, limit: 5, ...(storeId && { storeId }) } },
          }),
        )
      ).data,
    placeholderData: samePeriodStore(storeId),
  });

export const useCashStatus = (storeId: string | null) =>
  useQuery({
    queryKey: [...KEY, 'cash-status', storeId],
    queryFn: async () => (await unwrap(api.GET('/api/v1/dashboard/cash-status', { params: params(storeId) }))).data,
  });

export const refreshDashboard = () =>
  void queryClient.refetchQueries({ queryKey: KEY, type: 'active' }, { cancelRefetch: false });
