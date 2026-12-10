import { unwrap } from '@pos/api-client';
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';

import { api } from '@/features/session/app-session';

export const HISTORY_PAGE_SIZE = 20;

export interface HistoryQuery {
  /** `AAAA-MM-DD`: only the shifts opened that day. */
  date: string | null;
  cashRegisterId: string | null;
}

/**
 * The historial page by page, newest first. Its key hangs from `shift`, so
 * whatever changes a shift reads it again.
 */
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
    // While another filter loads, the list of before stays instead of going blank.
    placeholderData: keepPreviousData,
    enabled,
  });
}
