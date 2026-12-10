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
