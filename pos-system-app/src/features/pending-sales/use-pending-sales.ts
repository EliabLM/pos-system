import { unwrap } from '@pos/api-client';
import type { CreatePendingSaleRequest } from '@pos/dto-types';
import { useQuery } from '@tanstack/react-query';

import { api, queryClient } from '@/features/session/app-session';
import { useIdempotentMutation } from '@/features/session/idempotent-mutation';

/** How many of its latest pending sales the administrator sees in the list of sales. */
export const PENDING_SHOWN = 20;

/** The latest ventas pendientes de aprobación of whoever asks (all of them for the owner), newest first. */
export const usePendingSales = (enabled: boolean) =>
  useQuery({
    queryKey: ['pending-sales', 'list'],
    queryFn: async () =>
      (await unwrap(api.GET('/api/v1/pending-sales', { params: { query: { limit: PENDING_SHOWN } } }))).data,
    enabled,
  });

export const usePendingSale = (id: string) =>
  useQuery({
    queryKey: ['pending-sales', 'detail', id],
    queryFn: () => unwrap(api.GET('/api/v1/pending-sales/{id}', { params: { path: { id } } })),
  });

/** Sends a sale short of stock for the owner's approval: nothing is collected or taken from stock meanwhile. */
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

/** Whoever asked for the approval withdraws it while it waits: it is cancelled. */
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

/** How often the owner's inbox and its counter ask again, like the sale screens of the web. */
const REFRESH_MS = 15_000;

/** The ventas waiting for the owner, newest first, up to date on their own. */
export const useSalesToApprove = () =>
  useQuery({
    queryKey: ['pending-sales', 'to-approve'],
    queryFn: async () =>
      (await unwrap(api.GET('/api/v1/pending-sales', { params: { query: { status: 'PENDING', limit: 100 } } }))).data,
    refetchInterval: REFRESH_MS,
  });

/** How many ventas wait for the owner: the counter of the menu. Only the owner asks. */
export const useSalesToApproveCount = (enabled: boolean) =>
  useQuery({
    queryKey: ['pending-sales', 'count'],
    queryFn: async () => (await unwrap(api.GET('/api/v1/pending-sales/count'))).pending,
    enabled,
    refetchInterval: REFRESH_MS,
  });

/** The owner approves or rejects a pending sale. Approving moves sales, stock and the shift's cash. */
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
      // Refused or not, what is on screen may be old: everything but the profile asks again.
      onSettled: () => {
        for (const key of ['pending-sales', 'sales', 'products', 'shift']) {
          void queryClient.invalidateQueries({ queryKey: [key] });
        }
      },
    },
  );
