import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ApiClientError, unwrap, uploadPaymentReceipt } from '@pos/api-client';
import type { PaymentReceipt } from '@pos/dto-types';
import { api } from '@/lib/api/client';
import { sendReceiptPhoto } from '@/app/dashboard/purchases/features/payment-receipts';
import { useStore } from '@/store';

const UPLOAD_FAILED = 'No se pudo subir la foto';

const messageOf = (error: unknown, fallback: string): string =>
  error instanceof ApiClientError && error.problem.detail ? error.problem.detail : fallback;

const useRefreshLoans = () => {
  const queryClient = useQueryClient();
  const organizationId = useStore((state) => state.user?.organizationId);
  return () => queryClient.invalidateQueries({ queryKey: ['loans', organizationId] });
};

export interface LoanReceiptScope {
  loanId: string;
  paymentId: string | null;
}

const link = async (scope: LoanReceiptScope, key: string): Promise<PaymentReceipt[]> =>
  (
    await (scope.paymentId === null
      ? unwrap(api.POST('/api/v1/loans/{id}/receipts', { params: { path: { id: scope.loanId } }, body: { key } }))
      : unwrap(
          api.POST('/api/v1/loans/{id}/payments/{paymentId}/receipts', {
            params: { path: { id: scope.loanId, paymentId: scope.paymentId } },
            body: { key },
          }),
        ))
  ).receipts;

const unlink = async (scope: LoanReceiptScope, receiptId: string): Promise<PaymentReceipt[]> =>
  (
    await (scope.paymentId === null
      ? unwrap(api.DELETE('/api/v1/loans/{id}/receipts/{receiptId}', { params: { path: { id: scope.loanId, receiptId } } }))
      : unwrap(
          api.DELETE('/api/v1/loans/{id}/payments/{paymentId}/receipts/{receiptId}', {
            params: { path: { id: scope.loanId, paymentId: scope.paymentId, receiptId } },
          }),
        ))
  ).receipts;

export const useAddLoanReceipt = (scope: LoanReceiptScope) => {
  const refresh = useRefreshLoans();
  return useMutation({
    mutationFn: async (file: File) => {
      try {
        return await sendReceiptPhoto(
          { file, key: null },
          {
            upload: async (picked) => (await uploadPaymentReceipt(api, picked, picked.name)).key,
            link: (key) => link(scope, key),
          },
          () => undefined,
        );
      } catch (error) {
        throw new Error(messageOf(error, UPLOAD_FAILED));
      }
    },
    onSettled: refresh,
  });
};

export const useRemoveLoanReceipt = (scope: LoanReceiptScope) => {
  const refresh = useRefreshLoans();
  return useMutation({
    mutationFn: async (receiptId: string) => {
      try {
        return await unlink(scope, receiptId);
      } catch (error) {
        throw new Error(messageOf(error, 'No se pudo quitar la foto'));
      }
    },
    onSuccess: refresh,
  });
};
