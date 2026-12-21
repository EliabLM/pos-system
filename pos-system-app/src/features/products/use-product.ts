import { unwrap } from '@pos/api-client';
import { useQuery } from '@tanstack/react-query';

import { api } from '@/features/session/app-session';

export const fetchProduct = (id: string) => unwrap(api.GET('/api/v1/products/{id}', { params: { path: { id } } }));

export function useProduct(id: string, enabled = true) {
  return useQuery({
    queryKey: ['product', id],
    queryFn: () => fetchProduct(id),
    enabled,
  });
}
