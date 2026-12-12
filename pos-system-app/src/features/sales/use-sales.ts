import { unwrap } from '@pos/api-client';
import { infiniteQueryOptions, keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';

import { api, queryClient } from '@/features/session/app-session';

export const PAGE_SIZE = 20;

export type SaleStatusFilter = 'PAID' | 'CREDIT' | 'OVERDUE' | 'CANCELLED';

export interface SaleFilters {
  status: SaleStatusFilter | null;
  from: string | null;
  to: string | null;
  storeId: string | null;
}

const salesQuery = ({ status, from, to, storeId }: SaleFilters) =>
  infiniteQueryOptions({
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
  });

export const useSales = (filters: SaleFilters) =>
  useInfiniteQuery({ ...salesQuery(filters), placeholderData: keepPreviousData });

export const rereadSales = () =>
  queryClient.fetchInfiniteQuery(salesQuery({ status: null, from: null, to: null, storeId: null }));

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
