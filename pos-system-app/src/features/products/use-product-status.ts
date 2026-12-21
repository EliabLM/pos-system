import { ApiClientError, unwrap } from '@pos/api-client';
import { useMutation } from '@tanstack/react-query';

import { api, queryClient } from '@/features/session/app-session';
import { showSaved } from './use-edit-product';

export const useSetActive = (id: string) =>
  useMutation({
    mutationFn: (isActive: boolean) =>
      unwrap(api.PATCH('/api/v1/products/{id}', { params: { path: { id } }, body: { isActive } })),
    onSuccess: showSaved,
  });

export const useDeleteProduct = (id: string) =>
  useMutation({
    mutationFn: async () => {
      try {
        await unwrap(api.DELETE('/api/v1/products/{id}', { params: { path: { id } } }));
      } catch (error) {
        if (!(error instanceof ApiClientError && error.status === 404)) throw error;
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['product', id], refetchType: 'none' });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
    },
  });
