import { ApiClientError, unwrap } from '@pos/api-client';
import type { CreateSupplierRequest, Supplier, UpdateSupplierRequest } from '@pos/dto-types';
import { useMutation, useQuery } from '@tanstack/react-query';

import { api, queryClient, useKnownRole } from '@/features/session/app-session';

async function allSuppliers() {
  const suppliers: Supplier[] = [];
  let cursor: string | null = null;
  do {
    const page: { data: Supplier[]; pageInfo: { nextCursor: string | null } } = await unwrap(
      api.GET('/api/v1/suppliers', {
        params: { query: { status: 'all', limit: 100, ...(cursor ? { cursor } : {}) } },
      }),
    );
    suppliers.push(...page.data);
    cursor = page.pageInfo.nextCursor;
  } while (cursor);
  return suppliers;
}

export const useSuppliers = () =>
  useQuery({
    queryKey: ['suppliers', 'all', 'settings'],
    queryFn: allSuppliers,
    enabled: useKnownRole() === 'OWNER',
  });

export const useSupplierStatistics = (id: string) =>
  useQuery({
    queryKey: ['supplier', id, 'statistics'],
    queryFn: () => unwrap(api.GET('/api/v1/suppliers/{id}/statistics', { params: { path: { id } } })),
  });

export const useRecentSupplierPurchases = (id: string) =>
  useQuery({
    queryKey: ['supplier', id, 'purchases'],
    queryFn: () =>
      unwrap(api.GET('/api/v1/suppliers/{id}/purchases', { params: { path: { id }, query: { limit: 5 } } })),
  });

const refresh = () => {
  void queryClient.invalidateQueries({ queryKey: ['suppliers'] });
  void queryClient.invalidateQueries({ queryKey: ['purchases'] });
};

export const useCreateSupplier = () =>
  useMutation({
    mutationFn: (body: CreateSupplierRequest) => unwrap(api.POST('/api/v1/suppliers', { body })),
    onSettled: refresh,
  });

export const useUpdateSupplier = (id: string) =>
  useMutation({
    mutationFn: (body: UpdateSupplierRequest) =>
      unwrap(api.PATCH('/api/v1/suppliers/{id}', { params: { path: { id } }, body })),
    onSettled: refresh,
  });

export const useDeleteSupplier = (id: string) =>
  useMutation({
    mutationFn: async () => {
      try {
        await unwrap(api.DELETE('/api/v1/suppliers/{id}', { params: { path: { id } } }));
      } catch (error) {
        if (!(error instanceof ApiClientError && error.status === 404)) throw error;
      }
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['supplier', id], refetchType: 'none' }),
    onSettled: refresh,
  });
