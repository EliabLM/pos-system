import { useQueryClient } from '@tanstack/react-query';
import { useIdempotentMutation } from '@/hooks/useIdempotentMutation';
import { api } from '@/lib/api/client';
import { callSalesApi as call, toUpdateSalePaymentRequest } from '@/lib/api/sales';
import { useStore } from '@/store';
import type { SalePaymentInput, UpdateSalePaymentInput } from '@/actions/sale/sale.schemas';

interface AddSalePaymentParams {
  saleId: string;
  paymentData: SalePaymentInput;
}

interface SalePaymentRef {
  saleId: string;
  paymentId: string;
}

interface UpdateSalePaymentParams extends SalePaymentRef {
  updateData: UpdateSalePaymentInput;
}

const useRefreshSale = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);
  return async (_data: unknown, { saleId }: { saleId: string }) => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['sale', saleId] }),
      queryClient.invalidateQueries({ queryKey: ['sales', user?.organizationId] }),
    ]);
  };
};

export const useAddSalePayment = () =>
  useIdempotentMutation(
    ({ saleId, paymentData }: AddSalePaymentParams, key: string) =>
      call(
        api.POST('/api/v1/sales/{id}/payments', {
          params: { path: { id: saleId }, header: { 'Idempotency-Key': key } },
          body: {
            paymentMethodId: paymentData.paymentMethodId,
            amount: paymentData.amount,
            reference: paymentData.reference,
            notes: paymentData.notes,
          },
        }),
      ),
    { onSuccess: useRefreshSale() },
  );

export const useUpdateSalePayment = () =>
  useIdempotentMutation(
    ({ saleId, paymentId, updateData }: UpdateSalePaymentParams, key: string) =>
      call(
        api.PATCH('/api/v1/sales/{id}/payments/{paymentId}', {
          params: { path: { id: saleId, paymentId }, header: { 'Idempotency-Key': key } },
          body: toUpdateSalePaymentRequest(updateData),
        }),
      ),
    { onSuccess: useRefreshSale() },
  );

export const useDeleteSalePayment = () =>
  useIdempotentMutation(
    ({ saleId, paymentId }: SalePaymentRef, key: string) =>
      call(
        api.DELETE('/api/v1/sales/{id}/payments/{paymentId}', {
          params: { path: { id: saleId, paymentId }, header: { 'Idempotency-Key': key } },
        }),
      ),
    { onSuccess: useRefreshSale() },
  );
