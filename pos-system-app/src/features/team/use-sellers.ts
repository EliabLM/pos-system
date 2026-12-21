import { ApiClientError, unwrap } from '@pos/api-client';
import type { Seller, UpdateSellerRequest } from '@pos/dto-types';
import { useMutation, useQuery } from '@tanstack/react-query';

import { api, queryClient, useKnownRole } from '@/features/session/app-session';

const SELLERS = ['sellers'];

async function allSellers() {
  const sellers: Seller[] = [];
  let cursor: string | null = null;
  do {
    const page: { data: Seller[]; pageInfo: { nextCursor: string | null } } = await unwrap(
      api.GET('/api/v1/sellers', {
        params: { query: { status: 'all', limit: 100, ...(cursor ? { cursor } : {}) } },
      }),
    );
    sellers.push(...page.data);
    cursor = page.pageInfo.nextCursor;
  } while (cursor);
  return sellers;
}

export const useTeamSellers = () =>
  useQuery({ queryKey: [...SELLERS, 'team'], queryFn: allSellers, enabled: useKnownRole() === 'OWNER' });

const refreshSellers = () => void queryClient.invalidateQueries({ queryKey: SELLERS });

export const useCreateSeller = () =>
  useMutation({
    mutationFn: (name: string) => unwrap(api.POST('/api/v1/sellers', { body: { name } })),
    onSettled: refreshSellers,
  });

export const useUpdateSeller = (id: string) =>
  useMutation({
    mutationFn: (body: UpdateSellerRequest) =>
      unwrap(api.PATCH('/api/v1/sellers/{id}', { params: { path: { id } }, body })),
    onSettled: refreshSellers,
  });

export const useDeleteSeller = (id: string) =>
  useMutation({
    mutationFn: async () => {
      try {
        await unwrap(api.DELETE('/api/v1/sellers/{id}', { params: { path: { id } } }));
      } catch (error) {
        if (!(error instanceof ApiClientError && error.status === 404)) throw error;
      }
    },
    onSettled: refreshSellers,
  });
