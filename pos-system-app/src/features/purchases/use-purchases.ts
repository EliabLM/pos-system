import { unwrap } from '@pos/api-client';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';

import { api } from '@/features/session/app-session';

export const PAGE_SIZE = 20;

/** The compras waiting to be received, newest first, page by page. */
export const usePendingPurchases = () =>
  useInfiniteQuery({
    queryKey: ['purchases', 'pending'],
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET('/api/v1/purchases', {
          params: { query: { status: 'PENDING', limit: PAGE_SIZE, ...(pageParam ? { cursor: pageParam } : {}) } },
        }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.pageInfo.nextCursor,
  });

export const usePurchase = (id: string) =>
  useQuery({
    queryKey: ['purchases', 'detail', id],
    queryFn: () => unwrap(api.GET('/api/v1/purchases/{id}', { params: { path: { id } } })),
  });
