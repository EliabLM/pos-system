import { unwrap } from '@pos/api-client';
import { useQuery } from '@tanstack/react-query';

import { api, queryClient } from '@/features/session/app-session';

const KEY = ['dashboard'];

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

export const refreshDashboard = () =>
  void queryClient.refetchQueries({ queryKey: KEY, type: 'active' }, { cancelRefetch: false });
