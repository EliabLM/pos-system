import { unwrap } from '@pos/api-client';
import type { CreateOpeningBalanceRequest, Purchase, UpdateOpeningBalanceRequest } from '@pos/dto-types';
import { useMutation } from '@tanstack/react-query';

import { api, queryClient } from '@/features/session/app-session';
import { isOutcomeUnknown, useIdempotentMutation } from '@/features/session/idempotent-mutation';

const keep = (purchase: Purchase) => queryClient.setQueryData(['purchases', 'detail', purchase.id], purchase);

const refresh = () => queryClient.invalidateQueries({ queryKey: ['purchases'] });

export const useCreateOpeningBalance = () =>
  useIdempotentMutation(
    (body: CreateOpeningBalanceRequest, key: string) =>
      unwrap(api.POST('/api/v1/opening-balances', { params: { header: { 'Idempotency-Key': key } }, body })),
    {
      onSuccess: keep,
      onSettled: (_, error) => {
        if (error && isOutcomeUnknown(error)) return;
        void refresh();
      },
    },
  );

export const useUpdateOpeningBalance = (id: string) =>
  useMutation({
    mutationFn: (changes: UpdateOpeningBalanceRequest) =>
      unwrap(api.PATCH('/api/v1/opening-balances/{id}', { params: { path: { id } }, body: changes })),
    onSuccess: keep,
    onSettled: refresh,
  });

export const useDeleteOpeningBalance = (id: string) =>
  useMutation({
    mutationFn: () => unwrap(api.DELETE('/api/v1/opening-balances/{id}', { params: { path: { id } } })),
    onSuccess: () => queryClient.removeQueries({ queryKey: ['purchases', 'detail', id] }),
    onSettled: refresh,
  });

export const useMarkStillOwed = (id: string) =>
  useMutation({
    mutationFn: () => unwrap(api.POST('/api/v1/purchases/{id}/still-owed', { params: { path: { id } } })),
    onSuccess: keep,
    onSettled: refresh,
  });

export const useUndoStillOwed = (id: string) =>
  useMutation({
    mutationFn: () => unwrap(api.DELETE('/api/v1/purchases/{id}/still-owed', { params: { path: { id } } })),
    onSuccess: keep,
    onSettled: refresh,
  });
