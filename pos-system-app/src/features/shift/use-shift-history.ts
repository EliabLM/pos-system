import { unwrap } from '@pos/api-client';
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';

import { api } from '@/features/session/app-session';

export const HISTORY_PAGE_SIZE = 20;

export interface HistoryQuery {
  date: string | null;
  cashRegisterId: string | null;
}

export function useShiftHistory({ date, cashRegisterId }: HistoryQuery, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: ['shift', 'history', date, cashRegisterId],
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET('/api/v1/shifts', {
          params: {
            query: {
              limit: HISTORY_PAGE_SIZE,
              ...(date ? { date } : {}),
              ...(cashRegisterId ? { cashRegisterId } : {}),
              ...(pageParam ? { cursor: pageParam } : {}),
            },
          },
        }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.pageInfo.nextCursor,
    placeholderData: keepPreviousData,
    enabled,
  });
}
