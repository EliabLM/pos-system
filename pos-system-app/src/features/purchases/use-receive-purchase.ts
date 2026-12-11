import { unwrap } from '@pos/api-client';

import { api, queryClient } from '@/features/session/app-session';
import { isOutcomeUnknown, useIdempotentMutation } from '@/features/session/idempotent-mutation';

/** Receives a pending compra: each product adds its quantity to the stock. */
export const useReceivePurchase = () =>
  useIdempotentMutation(
    (id: string, key: string) =>
      unwrap(api.POST('/api/v1/purchases/{id}/receive', { params: { path: { id }, header: { 'Idempotency-Key': key } } })),
    {
      onSuccess: (purchase) => queryClient.setQueryData(['purchases', 'detail', purchase.id], purchase),
      // Refused or not, what is on screen may be old. In doubt nothing is read
      // again: the screen offers to retry, and one failure is said once.
      onSettled: (_, error) => {
        if (error && isOutcomeUnknown(error)) return;
        for (const key of ['purchases', 'product', 'products']) {
          void queryClient.invalidateQueries({ queryKey: [key] });
        }
      },
    },
  );
