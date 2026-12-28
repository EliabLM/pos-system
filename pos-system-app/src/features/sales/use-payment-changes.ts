import { unwrap } from '@pos/api-client';
import type { Sale, UpdateSalePaymentRequest } from '@pos/dto-types';

import { api, queryClient } from '@/features/session/app-session';
import { useIdempotentMutation } from '@/features/session/idempotent-mutation';

const afterChange = (saleId: string) => ({
  onSuccess: (sale: Sale) => queryClient.setQueryData(['sales', 'detail', saleId], sale),
  onSettled: () => {
    void queryClient.invalidateQueries({ queryKey: ['sales'] });
    void queryClient.invalidateQueries({ queryKey: ['shift'] });
    void queryClient.invalidateQueries({ queryKey: ['customer'] });
    void queryClient.invalidateQueries({ queryKey: ['accounts-receivable'] });
  },
});

export const useUpdatePayment = (saleId: string, paymentId: string) =>
  useIdempotentMutation(
    (body: UpdateSalePaymentRequest, key: string) =>
      unwrap(
        api.PATCH('/api/v1/sales/{id}/payments/{paymentId}', {
          params: { path: { id: saleId, paymentId }, header: { 'Idempotency-Key': key } },
          body,
        }),
      ),
    afterChange(saleId),
  );

export const useDeletePayment = (saleId: string) =>
  useIdempotentMutation(
    (paymentId: string, key: string) =>
      unwrap(
        api.DELETE('/api/v1/sales/{id}/payments/{paymentId}', {
          params: { path: { id: saleId, paymentId }, header: { 'Idempotency-Key': key } },
        }),
      ),
    afterChange(saleId),
  );
