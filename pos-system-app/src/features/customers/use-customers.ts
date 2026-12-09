import { unwrap } from '@pos/api-client';
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';

import { api } from '@/features/session/app-session';

export const PAGE_SIZE = 20;

/** The customers page by page, searched in the API. */
export function useCustomers(search: string) {
  return useInfiniteQuery({
    queryKey: ['customers', search],
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET('/api/v1/customers', {
          params: { query: { limit: PAGE_SIZE, ...(search ? { search } : {}), ...(pageParam ? { cursor: pageParam } : {}) } },
        }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.pageInfo.nextCursor,
    // While a new search loads, the list of before stays instead of going blank.
    placeholderData: keepPreviousData,
  });
}
