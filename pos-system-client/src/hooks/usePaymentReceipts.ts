import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ApiClientError, unwrap, uploadPaymentReceipt } from '@pos/api-client';
import type { PaymentReceipt } from '@pos/dto-types';
import { api } from '@/lib/api/client';
import { useStore } from '@/store';

export type PaymentReceiptView = PaymentReceipt;

const UPLOAD_FAILED = 'No se pudo subir la foto';

const messageOf = (error: unknown, fallback: string): string =>
  error instanceof ApiClientError && error.problem.detail ? error.problem.detail : fallback;

export const usePaymentReceiptsEnabled = (): boolean =>
  useStore((state) => state.user?.role === 'OWNER' && state.user.paymentReceipts === true);

const useRefreshPurchases = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);
  return () => {
    queryClient.invalidateQueries({ queryKey: ['purchase'] });
    queryClient.invalidateQueries({ queryKey: ['purchases', user?.organizationId] });
  };
};

export async function attachReceiptFile(purchaseId: string, paymentId: string, file: File): Promise<PaymentReceipt[]> {
  try {
    const { key } = await uploadPaymentReceipt(api, file, file.name);
    const { receipts } = await unwrap(
      api.POST('/api/v1/purchases/{id}/payments/{paymentId}/receipts', {
        params: { path: { id: purchaseId, paymentId } },
        body: { key },
      }),
    );
    return receipts;
  } catch (error) {
    throw new Error(messageOf(error, UPLOAD_FAILED));
  }
}

export const useAddPaymentReceipt = (purchaseId: string) => {
  const refresh = useRefreshPurchases();
  return useMutation({
    mutationFn: ({ paymentId, file }: { paymentId: string; file: File }) => attachReceiptFile(purchaseId, paymentId, file),
    onSettled: refresh,
  });
};

export const useRemovePaymentReceipt = (purchaseId: string) => {
  const refresh = useRefreshPurchases();
  return useMutation({
    mutationFn: async ({ paymentId, receiptId }: { paymentId: string; receiptId: string }) => {
      try {
        const { receipts } = await unwrap(
          api.DELETE('/api/v1/purchases/{id}/payments/{paymentId}/receipts/{receiptId}', {
            params: { path: { id: purchaseId, paymentId, receiptId } },
          }),
        );
        return receipts;
      } catch (error) {
        throw new Error(messageOf(error, 'No se pudo quitar la foto'));
      }
    },
    onSuccess: refresh,
  });
};
