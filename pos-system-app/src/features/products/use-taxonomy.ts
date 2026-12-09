import { unwrap } from '@pos/api-client';
import { useInfiniteQuery } from '@tanstack/react-query';

import { api } from '@/features/session/app-session';

/** What the list of products is filtered by. */
export type TaxonomyKind = 'category' | 'brand';

export const TAXONOMY_PAGE_SIZE = 50;

/**
 * The categories or brands page by page. Only asked for while `enabled`: the
 * list of products does not need them until the picker opens.
 */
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
