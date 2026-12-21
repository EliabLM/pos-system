import { ApiClientError, unwrap } from '@pos/api-client';
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query';

import { allMembers } from '@/features/audit/use-audit';
import type { DayRange } from '@/features/expenses/format';
import { api, queryClient, useKnownRole } from '@/features/session/app-session';
import type { MovementType } from './format';

const PAGE_SIZE = 30;
const PRODUCT_RESULTS = 5;
const LIST = ['stock-movements', 'list'];
const detailKey = (id: string) => ['stock-movements', 'detail', id];

export interface MovementQuery extends DayRange {
  type: MovementType | null;
  productId: string | null;
  userId: string | null;
  search: string;
}

export const useMovements = ({ from, to, type, productId, userId, search }: MovementQuery, enabled = true) => {
  const owner = useKnownRole() === 'OWNER';
  return useInfiniteQuery({
    queryKey: [...LIST, from, to, type, productId, userId, search],
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET('/api/v1/stock-movements', {
          params: {
            query: {
              limit: PAGE_SIZE,
              from,
              to,
              ...(type ? { type } : {}),
              ...(productId ? { productId } : {}),
              ...(userId ? { userId } : {}),
              ...(search ? { search } : {}),
              ...(pageParam ? { cursor: pageParam } : {}),
            },
          },
        }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.pageInfo.nextCursor,
    placeholderData: keepPreviousData,
    enabled: enabled && owner,
  });
};

export const useMovement = (id: string) =>
  useQuery({
    queryKey: detailKey(id),
    queryFn: () => unwrap(api.GET('/api/v1/stock-movements/{id}', { params: { path: { id } } })),
    enabled: useKnownRole() === 'OWNER',
  });

export const useMovementUsers = () => useQuery({ queryKey: ['stock-movements', 'users'], queryFn: () => allMembers() });

export const useMovementProducts = (search: string) =>
  useQuery({
    queryKey: ['products', 'movements', search],
    queryFn: async () =>
      (
        await unwrap(
          api.GET('/api/v1/products', { params: { query: { limit: PRODUCT_RESULTS, status: 'all', search } } }),
        )
      ).data,
    enabled: search.length > 0,
    placeholderData: keepPreviousData,
  });

export const useDeleteMovement = (id: string, productId: string) =>
  useMutation({
    mutationFn: async () => {
      try {
        await unwrap(api.DELETE('/api/v1/stock-movements/{id}', { params: { path: { id } } }));
      } catch (error) {
        if (!(error instanceof ApiClientError) || error.status !== 404) throw error;
      }
    },
    onSuccess: () => queryClient.removeQueries({ queryKey: detailKey(id) }),
    onError: () => void queryClient.invalidateQueries({ queryKey: detailKey(id) }),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: LIST });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      void queryClient.invalidateQueries({ queryKey: ['product', productId] });
    },
  });
