import { ApiClientError, unwrap } from '@pos/api-client';
import type {
  Loan,
  LoanDetail,
  LoanPlanRequest,
  RecordLoanDiscountRequest,
  RecordLoanPaymentRequest,
  RecordLoanPrepaymentRequest,
  RecordLoanRequest,
  UpdateLoanPaymentRequest,
  UpdateLoanRequest,
} from '@pos/dto-types';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';

import { api, queryClient, useKnownRole } from '@/features/session/app-session';
import { isOutcomeUnknown, useIdempotentMutation } from '@/features/session/idempotent-mutation';
import { useReceiptUploads } from '@/features/purchases/use-receipt-photos';

const LIST = ['loans', 'list'];
const SUMMARY = ['loans', 'summary'];
const detailKey = (id: string) => ['loans', 'detail', id];

const useOwner = () => useKnownRole() === 'OWNER';

export const useLoans = () => {
  const owner = useOwner();
  return useQuery({
    queryKey: LIST,
    queryFn: () => unwrap(api.GET('/api/v1/loans')),
    enabled: owner,
  });
};

export const refreshLoansSummary = () =>
  void queryClient.refetchQueries({ queryKey: SUMMARY, type: 'active' }, { cancelRefetch: false });

export const useLoansSummary = (enabled: boolean) => {
  const owner = useOwner();
  return useQuery({
    queryKey: SUMMARY,
    queryFn: () => unwrap(api.GET('/api/v1/loans/summary')),
    enabled: enabled && owner,
  });
};

export const useLoan = (id: string) => {
  const owner = useOwner();
  return useQuery({
    queryKey: detailKey(id),
    queryFn: () => unwrap(api.GET('/api/v1/loans/{id}', { params: { path: { id } } })),
    enabled: owner,
  });
};

export const useLenderSuggestions = (typed: string, enabled: boolean) => {
  const owner = useOwner();
  const q = typed.trim();
  return useQuery({
    queryKey: ['loans', 'lenders', q],
    queryFn: async ({ signal }) =>
      (await unwrap(api.GET('/api/v1/loans/lenders', { params: { query: q ? { q } : {} }, signal }))).data,
    enabled: enabled && owner,
    placeholderData: keepPreviousData,
  });
};

export const rereadLoans = () => queryClient.refetchQueries({ queryKey: LIST }, { throwOnError: true });

const keep = (loan: Loan) =>
  queryClient.setQueryData<LoanDetail>(detailKey(loan.id), (old) => (old ? { ...old, ...loan } : old));

export const rereadLoan = (id: string) =>
  queryClient.refetchQueries({ queryKey: detailKey(id) }, { throwOnError: true });

const refresh = (loan?: Loan) => {
  if (loan) keep(loan);
  void queryClient.invalidateQueries({ queryKey: ['loans'] });
};

const settled = (_: unknown, error: Error | null) => {
  if (error && isOutcomeUnknown(error)) return;
  void queryClient.invalidateQueries({ queryKey: ['loans'] });
};

export const useRecordLoan = () =>
  useIdempotentMutation(
    (body: RecordLoanRequest, key: string) =>
      unwrap(api.POST('/api/v1/loans', { params: { header: { 'Idempotency-Key': key } }, body })),
    { onSuccess: refresh },
  );

export const useUpdateLoan = (id: string) =>
  useMutation({
    mutationFn: (body: UpdateLoanRequest) =>
      unwrap(api.PATCH('/api/v1/loans/{id}', { params: { path: { id } }, body })),
    onSuccess: refresh,
  });

export const useDeleteLoan = (id: string) =>
  useMutation({
    mutationFn: async () => {
      try {
        await unwrap(api.DELETE('/api/v1/loans/{id}', { params: { path: { id } } }));
      } catch (error) {
        if (!(error instanceof ApiClientError) || error.status !== 404) throw error;
      }
    },
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: detailKey(id) });
      void queryClient.invalidateQueries({ queryKey: ['loans'] });
    },
  });

export const useSetLoanPlan = (id: string) =>
  useMutation({
    mutationFn: (body: LoanPlanRequest) => unwrap(api.POST('/api/v1/loans/{id}/plan', { params: { path: { id } }, body })),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: ['loans'] }),
  });

export const useRemoveLoanPlan = (id: string) =>
  useMutation({
    mutationFn: () => unwrap(api.DELETE('/api/v1/loans/{id}/plan', { params: { path: { id } } })),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: ['loans'] }),
  });

export const useRecordLoanPayment = (id: string) =>
  useIdempotentMutation(
    (body: RecordLoanPaymentRequest, key: string) =>
      unwrap(
        api.POST('/api/v1/loans/{id}/payments', { params: { path: { id }, header: { 'Idempotency-Key': key } }, body }),
      ),
    { onSuccess: ({ loan }) => keep(loan), onSettled: settled },
  );

export const useUpdateLoanPayment = (id: string) =>
  useMutation({
    mutationFn: ({ paymentId, changes }: { paymentId: string; changes: UpdateLoanPaymentRequest }) =>
      unwrap(api.PATCH('/api/v1/loans/{id}/payments/{paymentId}', { params: { path: { id, paymentId } }, body: changes })),
    onSuccess: ({ loan }) => keep(loan),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: ['loans'] }),
  });

export const useDeleteLoanPayment = (id: string) =>
  useMutation({
    mutationFn: ({ paymentId, plan }: { paymentId: string; plan?: LoanPlanRequest | null }) =>
      unwrap(
        api.DELETE('/api/v1/loans/{id}/payments/{paymentId}', {
          params: { path: { id, paymentId } },
          ...(plan ? { body: { plan } } : {}),
        }),
      ),
    onSuccess: ({ loan }) => keep(loan),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: ['loans'] }),
  });

export const useRecordLoanPrepayment = (id: string) =>
  useIdempotentMutation(
    (body: RecordLoanPrepaymentRequest, key: string) =>
      unwrap(
        api.POST('/api/v1/loans/{id}/prepayments', {
          params: { path: { id }, header: { 'Idempotency-Key': key } },
          body,
        }),
      ),
    { onSuccess: ({ loan }) => keep(loan), onSettled: settled },
  );

export const useRecordLoanDiscount = (id: string) =>
  useIdempotentMutation(
    (body: RecordLoanDiscountRequest, key: string) =>
      unwrap(
        api.POST('/api/v1/loans/{id}/discounts', {
          params: { path: { id }, header: { 'Idempotency-Key': key } },
          body,
        }),
      ),
    { onSuccess: ({ loan }) => keep(loan), onSettled: settled },
  );

export const useDeleteLoanDiscount = (id: string) =>
  useMutation({
    mutationFn: ({ discountId, plan }: { discountId: string; plan?: LoanPlanRequest | null }) =>
      unwrap(
        api.DELETE('/api/v1/loans/{id}/discounts/{discountId}', {
          params: { path: { id, discountId } },
          ...(plan ? { body: { plan } } : {}),
        }),
      ),
    onSuccess: ({ loan }) => keep(loan),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: ['loans'] }),
  });

export interface LoanReceiptTarget {
  loanId: string;
  paymentId: string | null;
}

const linkReceipt = (key: string, { loanId, paymentId }: LoanReceiptTarget) =>
  paymentId
    ? unwrap(
        api.POST('/api/v1/loans/{id}/payments/{paymentId}/receipts', {
          params: { path: { id: loanId, paymentId } },
          body: { key },
        }),
      )
    : unwrap(api.POST('/api/v1/loans/{id}/receipts', { params: { path: { id: loanId } }, body: { key } }));

const refreshLoans = () => queryClient.invalidateQueries({ queryKey: ['loans'] });

export const useLoanReceiptPhotos = () => useReceiptUploads<LoanReceiptTarget>(linkReceipt, refreshLoans);

export const useRemoveLoanReceipt = (loanId: string, paymentId: string | null) =>
  useMutation({
    mutationFn: (receiptId: string) =>
      paymentId
        ? unwrap(
            api.DELETE('/api/v1/loans/{id}/payments/{paymentId}/receipts/{receiptId}', {
              params: { path: { id: loanId, paymentId, receiptId } },
            }),
          )
        : unwrap(
            api.DELETE('/api/v1/loans/{id}/receipts/{receiptId}', { params: { path: { id: loanId, receiptId } } }),
          ),
    onSettled: refreshLoans,
  });
