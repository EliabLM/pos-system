import { unwrap } from '@pos/api-client';
import type { SalePaymentRequest } from '@pos/dto-types';

import { api, queryClient } from '@/features/session/app-session';
import { useIdempotentMutation } from '@/features/session/idempotent-mutation';

/**
 * Registers an abono to a sale; whatever the API answered, the sales, the shift
 * and what the customers owe are read again.
 */
export const useAddAbono = (saleId: string) =>
  useIdempotentMutation(
    (body: SalePaymentRequest, key: string) =>
      unwrap(
        api.POST('/api/v1/sales/{id}/payments', {
          params: { path: { id: saleId }, header: { 'Idempotency-Key': key } },
          body,
        }),
      ),
    {
      onSuccess: (sale) => queryClient.setQueryData(['sales', 'detail', saleId], sale),
      onSettled: () => {
        void queryClient.invalidateQueries({ queryKey: ['sales'] });
        void queryClient.invalidateQueries({ queryKey: ['shift'] });
        void queryClient.invalidateQueries({ queryKey: ['customer'] });
      },
    },
  );
