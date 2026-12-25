import { unwrap } from '@pos/api-client';
import type { Purchase } from '@pos/dto-types';
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';

import { api } from '@/features/session/app-session';

export const PAGE_SIZE = 20;

export type PurchaseStatus = Purchase['status'];

export interface PurchasesQuery {
  kind?: Purchase['kind'];
  supplierId?: string;
  status?: PurchaseStatus;
  paymentStatus?: 'OWING';
  overdue?: 'true';
}

export const usePurchases = (filter: PurchasesQuery) =>
  useInfiniteQuery({
    queryKey: ['purchases', 'list', filter],
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET('/api/v1/purchases', {
          params: {
            query: { limit: PAGE_SIZE, ...filter, ...(pageParam ? { cursor: pageParam } : {}) },
          },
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

export const useSuppliers = (search: string) =>
  useInfiniteQuery({
    queryKey: ['suppliers', search],
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET('/api/v1/suppliers', {
          params: {
            query: { limit: PAGE_SIZE, ...(search ? { search } : {}), ...(pageParam ? { cursor: pageParam } : {}) },
          },
        }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.pageInfo.nextCursor,
    placeholderData: keepPreviousData,
  });
