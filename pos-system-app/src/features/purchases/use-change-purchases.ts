import { unwrap } from '@pos/api-client';
import type { CreatePurchaseRequest, Purchase } from '@pos/dto-types';
import { useMutation } from '@tanstack/react-query';

import { api, queryClient } from '@/features/session/app-session';
import { isOutcomeUnknown, useIdempotentMutation } from '@/features/session/idempotent-mutation';

const WEB_CANCEL_REASON = 'Cancelada por el usuario';

const keep = (purchase: Purchase) => queryClient.setQueryData(['purchases', 'detail', purchase.id], purchase);

export const rereadPurchases = () => queryClient.refetchQueries({ queryKey: ['purchases'] }, { throwOnError: true });

export const useCreatePurchase = () =>
  useIdempotentMutation(
    (body: CreatePurchaseRequest, key: string) =>
      unwrap(api.POST('/api/v1/purchases', { params: { header: { 'Idempotency-Key': key } }, body })),
    {
      onSuccess: keep,
      onSettled: (_, error) => {
        if (error && isOutcomeUnknown(error)) return;
        void queryClient.invalidateQueries({ queryKey: ['purchases'] });
      },
    },
  );

export const useCancelPurchase = () =>
  useMutation({
    mutationFn: (id: string) =>
      unwrap(api.POST('/api/v1/purchases/{id}/cancel', { params: { path: { id } }, body: { reason: WEB_CANCEL_REASON } })),
    onSuccess: keep,
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['purchases'] }),
  });
