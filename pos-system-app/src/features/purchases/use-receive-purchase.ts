import { unwrap } from '@pos/api-client';

import { api, queryClient } from '@/features/session/app-session';
import { isOutcomeUnknown, useIdempotentMutation } from '@/features/session/idempotent-mutation';

export const useReceivePurchase = () =>
  useIdempotentMutation(
    (id: string, key: string) =>
      unwrap(api.POST('/api/v1/purchases/{id}/receive', { params: { path: { id }, header: { 'Idempotency-Key': key } } })),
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
