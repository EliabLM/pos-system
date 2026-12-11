import { unwrap } from '@pos/api-client';
import { useQuery } from '@tanstack/react-query';

import { api, queryClient } from '@/features/session/app-session';

const KEY = ['dashboard'];

/** `null`: every store. An administrator always gets its own, whatever is asked. */
const params = (storeId: string | null) => ({ query: storeId ? { storeId } : {} });

/** Today against yesterday. */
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

/** Reads again what is on screen; a request already on its way is not repeated. */
export const refreshDashboard = () =>
  void queryClient.refetchQueries({ queryKey: KEY, type: 'active' }, { cancelRefetch: false });
