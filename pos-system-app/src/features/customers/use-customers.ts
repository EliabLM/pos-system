import { unwrap } from '@pos/api-client';
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';

import { api } from '@/features/session/app-session';

export const PAGE_SIZE = 20;

export type CustomerStatus = 'active' | 'inactive' | 'all';

export function useCustomers(search: string, status: CustomerStatus) {
  return useInfiniteQuery({
    queryKey: ['customers', 'list', search, status],
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET('/api/v1/customers', {
          params: { query: { limit: PAGE_SIZE, status, ...(search ? { search } : {}), ...(pageParam ? { cursor: pageParam } : {}) } },
        }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.pageInfo.nextCursor,
    placeholderData: keepPreviousData,
  });
}
