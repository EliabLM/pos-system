import { unwrap } from '@pos/api-client';
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';

import { api } from '@/features/session/app-session';

export const PAGE_SIZE = 20;

/** `CREDIT` is every venta a crédito; `OVERDUE`, the ones past their due date. */
export type SaleStatusFilter = 'PAID' | 'CREDIT' | 'OVERDUE' | 'CANCELLED';

export interface SaleFilters {
  status: SaleStatusFilter | null;
  /** Business days, `AAAA-MM-DD`. */
  from: string | null;
  to: string | null;
  storeId: string | null;
}

/** The sales page by page, newest first, filtered in the API. */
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
    // While a new filter loads, the list of before stays instead of going blank.
    placeholderData: keepPreviousData,
  });
}

export const useSale = (id: string) =>
  useQuery({
    queryKey: ['sales', 'detail', id],
    queryFn: () => unwrap(api.GET('/api/v1/sales/{id}', { params: { path: { id } } })),
  });

/** The stores the owner filters by. */
export const useStores = (enabled: boolean) =>
  useQuery({
    queryKey: ['stores'],
    queryFn: async () => (await unwrap(api.GET('/api/v1/stores', { params: { query: { limit: 100 } } }))).data,
    enabled,
  });
