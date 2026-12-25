import { unwrap } from '@pos/api-client';
import type { ReceivePurchaseRequest } from '@pos/dto-types';

import { api, queryClient } from '@/features/session/app-session';
import { isOutcomeUnknown, useIdempotentMutation } from '@/features/session/idempotent-mutation';

export interface ReceiveInput {
  id: string;
  terms?: ReceivePurchaseRequest;
}

export const useReceivePurchase = () =>
  useIdempotentMutation(
    ({ id, terms }: ReceiveInput, key: string) =>
      unwrap(
        api.POST('/api/v1/purchases/{id}/receive', {
          params: { path: { id }, header: { 'Idempotency-Key': key } },
          ...(terms ? { body: terms } : {}),
        }),
      ),
    {
      onSuccess: (purchase) => queryClient.setQueryData(['purchases', 'detail', purchase.id], purchase),
      onSettled: (_, error) => {
        if (error && isOutcomeUnknown(error)) return;
        for (const key of ['purchases', 'product', 'products']) {
          void queryClient.invalidateQueries({ queryKey: [key] });
        }
      },
    },
  );
