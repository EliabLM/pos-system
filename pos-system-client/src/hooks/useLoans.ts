import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { unwrap } from '@pos/api-client';
import type {
  Loan,
  LoanDetail,
  LoanList,
  LoanPayment,
  LoanPlanRequest,
  RecordLoanPaymentRequest,
  RecordLoanRequest,
  UpdateLoanPaymentRequest,
  UpdateLoanRequest,
} from '@pos/dto-types';
import { useIdempotentMutation } from '@/hooks/useIdempotentMutation';
import { api } from '@/lib/api/client';
import { useStore } from '@/store';

export type LoanView = Loan;
export type LoanListView = LoanList;
export type LoanDetailView = LoanDetail;
export type LoanPaymentView = LoanPayment;

const useScope = () => useStore((state) => state.user?.organizationId);

export const useLoans = () => {
  const organizationId = useScope();
  return useQuery({
    queryKey: ['loans', organizationId, 'list'],
    queryFn: () => unwrap(api.GET('/api/v1/loans')),
    enabled: !!organizationId,
    staleTime: 0,
  });
};

export const useLoan = (id: string) => {
  const organizationId = useScope();
  return useQuery({
    queryKey: ['loans', organizationId, 'detail', id],
    queryFn: () => unwrap(api.GET('/api/v1/loans/{id}', { params: { path: { id } } })),
    enabled: !!organizationId && !!id,
    staleTime: 0,
  });
};

export const useLenderSuggestions = (query: string, enabled: boolean) => {
  const organizationId = useScope();
  const q = query.trim();
  return useQuery({
    queryKey: ['loans', organizationId, 'lenders', q],
    queryFn: async () => (await unwrap(api.GET('/api/v1/loans/lenders', { params: { query: q ? { q } : {} } }))).data,
    enabled: enabled && !!organizationId,
    staleTime: 60 * 1000,
    placeholderData: (previous) => previous,
  });
};

const useRefreshLoans = () => {
  const queryClient = useQueryClient();
  const organizationId = useScope();
  return () => queryClient.invalidateQueries({ queryKey: ['loans', organizationId] });
};

export const useRecordLoan = () => {
  const refresh = useRefreshLoans();
  return useIdempotentMutation(
    (input: RecordLoanRequest, idempotencyKey) =>
      unwrap(api.POST('/api/v1/loans', { params: { header: { 'Idempotency-Key': idempotencyKey } }, body: input })),
    { onSuccess: () => refresh() },
  );
};

export const useUpdateLoan = () => {
  const refresh = useRefreshLoans();
  return useMutation({
    mutationFn: ({ id, changes }: { id: string; changes: UpdateLoanRequest }) =>
      unwrap(api.PATCH('/api/v1/loans/{id}', { params: { path: { id } }, body: changes })),
    onSuccess: () => refresh(),
  });
};

export const useDeleteLoan = () => {
  const refresh = useRefreshLoans();
  return useMutation({
    mutationFn: (id: string) => unwrap(api.DELETE('/api/v1/loans/{id}', { params: { path: { id } } })),
    onSuccess: () => refresh(),
  });
};

export const useRecordLoanPayment = (loanId: string) => {
  const refresh = useRefreshLoans();
  return useIdempotentMutation(
    (input: RecordLoanPaymentRequest, idempotencyKey) =>
      unwrap(
        api.POST('/api/v1/loans/{id}/payments', {
          params: { path: { id: loanId }, header: { 'Idempotency-Key': idempotencyKey } },
          body: input,
        }),
      ),
    { onSuccess: () => refresh() },
  );
};

export const useUpdateLoanPayment = (loanId: string) => {
  const refresh = useRefreshLoans();
  return useMutation({
    mutationFn: ({ paymentId, changes }: { paymentId: string; changes: UpdateLoanPaymentRequest }) =>
      unwrap(api.PATCH('/api/v1/loans/{id}/payments/{paymentId}', { params: { path: { id: loanId, paymentId } }, body: changes })),
    onSuccess: () => refresh(),
  });
};

export const useDeleteLoanPayment = (loanId: string) => {
  const refresh = useRefreshLoans();
  return useMutation({
    mutationFn: (paymentId: string) =>
      unwrap(api.DELETE('/api/v1/loans/{id}/payments/{paymentId}', { params: { path: { id: loanId, paymentId } } })),
    onSuccess: () => refresh(),
  });
};

export const useSetLoanPlan = (loanId: string) => {
  const refresh = useRefreshLoans();
  return useMutation({
    mutationFn: (plan: LoanPlanRequest) =>
      unwrap(api.POST('/api/v1/loans/{id}/plan', { params: { path: { id: loanId } }, body: plan })),
    onSuccess: () => refresh(),
  });
};

export const useRemoveLoanPlan = (loanId: string) => {
  const refresh = useRefreshLoans();
  return useMutation({
    mutationFn: () => unwrap(api.DELETE('/api/v1/loans/{id}/plan', { params: { path: { id: loanId } } })),
    onSuccess: () => refresh(),
  });
};
