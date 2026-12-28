import { unwrap } from '@pos/api-client';
import type { CancelSaleRequest } from '@pos/dto-types';

import { api, queryClient, reread } from '@/features/session/app-session';
import { useIdempotentMutation } from '@/features/session/idempotent-mutation';

export async function rereadAfterCancel(id: string) {
  await reread(['sales', 'detail', id]);
  for (const key of ['shift', 'products', 'customers', 'customer', 'accounts-receivable']) {
    void queryClient.invalidateQueries({ queryKey: [key] });
  }
}

export const useCancelSale = (id: string) =>
  useIdempotentMutation(
    (body: CancelSaleRequest, key: string) =>
      unwrap(
        api.POST('/api/v1/sales/{id}/cancel', { params: { path: { id }, header: { 'Idempotency-Key': key } }, body }),
      ),
    {
      onSuccess: (sale) => queryClient.setQueryData(['sales', 'detail', id], sale),
      onSettled: () => {
        for (const key of ['sales', 'shift', 'products', 'customers', 'customer', 'accounts-receivable']) {
          void queryClient.invalidateQueries({ queryKey: [key] });
        }
      },
    },
  );
