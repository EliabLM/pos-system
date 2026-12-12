import { unwrap } from '@pos/api-client';
import { useInfiniteQuery } from '@tanstack/react-query';

import { api } from '@/features/session/app-session';

export type TaxonomyKind = 'category' | 'brand';

export const TAXONOMY_PAGE_SIZE = 50;

export function useTaxonomy(kind: TaxonomyKind, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: [kind === 'category' ? 'categories' : 'brands'],
    queryFn: ({ pageParam }) => {
      const query = { limit: TAXONOMY_PAGE_SIZE, ...(pageParam ? { cursor: pageParam } : {}) };
      return unwrap(
        kind === 'category'
          ? api.GET('/api/v1/categories', { params: { query } })
          : api.GET('/api/v1/brands', { params: { query } }),
      );
    },
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.pageInfo.nextCursor,
    enabled,
  });
}
