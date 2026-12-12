import { unwrap } from '@pos/api-client';
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';

import { api } from '@/features/session/app-session';

export const PAGE_SIZE = 20;

export type SaleStatusFilter = 'PAID' | 'CREDIT' | 'OVERDUE' | 'CANCELLED';

export interface SaleFilters {
  status: SaleStatusFilter | null;
  from: string | null;
  to: string | null;
  storeId: string | null;
}

export function useSales({ status, from, to, storeId }: SaleFilters) {
  return useInfiniteQuery({
    queryKey: ['sales', 'list', status, from, to, storeId],
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET('/api/v1/sales', {
          params: {
            query: {
              limit: PAGE_SIZE,
              ...(status ? { status } : {}),
              ...(from ? { from } : {}),
              ...(to ? { to } : {}),
              ...(storeId ? { storeId } : {}),
              ...(pageParam ? { cursor: pageParam } : {}),
            },
          },
        }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.pageInfo.nextCursor,
    placeholderData: keepPreviousData,
  });
}

export const useSale = (id: string) =>
  useQuery({
    queryKey: ['sales', 'detail', id],
    queryFn: () => unwrap(api.GET('/api/v1/sales/{id}', { params: { path: { id } } })),
  });

export const useStores = (enabled: boolean) =>
  useQuery({
    queryKey: ['stores'],
    queryFn: async () => (await unwrap(api.GET('/api/v1/stores', { params: { query: { limit: 100 } } }))).data,
    enabled,
  });
