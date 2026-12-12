import { unwrap } from '@pos/api-client';
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import { api } from '@/features/session/app-session';

export const PAGE_SIZE = 20;

export interface ProductFilters {
  search: string;
  categoryId?: string | undefined;
  brandId?: string | undefined;
}

export function useProducts({ search, categoryId, brandId }: ProductFilters) {
  return useInfiniteQuery({
    queryKey: ['products', search, categoryId ?? null, brandId ?? null],
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET('/api/v1/products', {
          params: {
            query: {
              limit: PAGE_SIZE,
              ...(search ? { search } : {}),
              ...(categoryId ? { categoryId } : {}),
              ...(brandId ? { brandId } : {}),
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

export function useSettled(value: string, delay = 300): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return settled;
}
