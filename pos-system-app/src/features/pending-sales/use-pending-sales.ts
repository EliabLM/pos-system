import { unwrap } from '@pos/api-client';
import type { CreatePendingSaleRequest } from '@pos/dto-types';
import { queryOptions, useQuery } from '@tanstack/react-query';

import { api, queryClient } from '@/features/session/app-session';
import { useIdempotentMutation } from '@/features/session/idempotent-mutation';

export const PENDING_SHOWN = 20;

const pendingSalesQuery = queryOptions({
  queryKey: ['pending-sales', 'list'],
  queryFn: async () =>
    (await unwrap(api.GET('/api/v1/pending-sales', { params: { query: { limit: PENDING_SHOWN } } }))).data,
});

export const usePendingSales = (enabled: boolean) => useQuery({ ...pendingSalesQuery, enabled });

export const rereadPendingSales = () => queryClient.fetchQuery(pendingSalesQuery);

export const usePendingSale = (id: string) =>
  useQuery({
    queryKey: ['pending-sales', 'detail', id],
    queryFn: () => unwrap(api.GET('/api/v1/pending-sales/{id}', { params: { path: { id } } })),
  });

export const useRequestApproval = () =>
  useIdempotentMutation(
    (body: CreatePendingSaleRequest, key: string) =>
      unwrap(api.POST('/api/v1/pending-sales', { params: { header: { 'Idempotency-Key': key } }, body })),
    {
      onSettled: () => {
        void queryClient.invalidateQueries({ queryKey: ['pending-sales'] });
        void queryClient.invalidateQueries({ queryKey: ['products'] });
      },
    },
  );

export const useWithdrawPendingSale = () =>
  useIdempotentMutation(
    (id: string, key: string) =>
      unwrap(
        api.POST('/api/v1/pending-sales/{id}/withdraw', { params: { path: { id }, header: { 'Idempotency-Key': key } } }),
      ),
    {
      onSuccess: (pending) => queryClient.setQueryData(['pending-sales', 'detail', pending.id], pending),
      onSettled: () => void queryClient.invalidateQueries({ queryKey: ['pending-sales', 'list'] }),
    },
  );

const REFRESH_MS = 15_000;

export const useSalesToApprove = () =>
  useQuery({
    queryKey: ['pending-sales', 'to-approve'],
    queryFn: async () =>
      (await unwrap(api.GET('/api/v1/pending-sales', { params: { query: { status: 'PENDING', limit: 100 } } }))).data,
    refetchInterval: REFRESH_MS,
  });

export const useSalesToApproveCount = (enabled: boolean) =>
  useQuery({
    queryKey: ['pending-sales', 'count'],
    queryFn: async () => (await unwrap(api.GET('/api/v1/pending-sales/count'))).pending,
    enabled,
    refetchInterval: REFRESH_MS,
  });

export const useDecidePendingSale = () =>
  useIdempotentMutation(
    ({ id, decision }: { id: string; decision: 'approve' | 'reject' }, key: string) => {
      const params = { path: { id }, header: { 'Idempotency-Key': key } };
      return unwrap(
        decision === 'approve'
          ? api.POST('/api/v1/pending-sales/{id}/approve', { params })
          : api.POST('/api/v1/pending-sales/{id}/reject', { params }),
      );
    },
    {
      onSuccess: (pending) => queryClient.setQueryData(['pending-sales', 'detail', pending.id], pending),
      onSettled: () => {
        for (const key of ['pending-sales', 'sales', 'products', 'shift']) {
          void queryClient.invalidateQueries({ queryKey: [key] });
        }
      },
    },
  );
