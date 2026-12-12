import { unwrap } from '@pos/api-client';
import { useQuery } from '@tanstack/react-query';

import { api } from '@/features/session/app-session';

export function useProduct(id: string) {
  return useQuery({
    queryKey: ['product', id],
    queryFn: () => unwrap(api.GET('/api/v1/products/{id}', { params: { path: { id } } })),
  });
}
