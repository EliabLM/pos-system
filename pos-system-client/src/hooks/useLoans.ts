import { useCallback, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { unwrap } from '@pos/api-client';
import type {
  Loan,
  LoanDetail,
  LoanList,
  LoanDiscount,
  LoanPayment,
  LoanPlanRequest,
  RecordLoanDiscountRequest,
  RecordLoanPaymentRequest,
  RecordLoanPrepaymentRequest,
  RecordLoanRequest,
  UpdateLoanPaymentRequest,
  UpdateLoanRequest,
} from '@pos/dto-types';
import { useIdempotentMutation } from '@/hooks/useIdempotentMutation';
import { api } from '@/lib/api/client';
import { fetchReportExcel, saveFile } from '@/lib/api/report-download';
import { useStore } from '@/store';

export type LoanView = Loan;
export type LoanListView = LoanList;
export type LoanDetailView = LoanDetail;
export type LoanPaymentView = LoanPayment;
export type LoanDiscountView = LoanDiscount;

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

export const useLoansExcel = () => {
  const [isDownloading, setIsDownloading] = useState(false);

  const download = useCallback(async () => {
    setIsDownloading(true);
    try {
      const file = await fetchReportExcel({ report: 'loans.list' });
      saveFile(file);
      toast.success(`Se descargó ${file.fileName}: tus préstamos y sus pagos, abonos y rebajas.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo preparar el Excel. Inténtalo de nuevo.');
    } finally {
      setIsDownloading(false);
    }
  }, []);

  return { download, isDownloading };
};

export const useLoansSummary = (enabled = true) => {
  const organizationId = useScope();
  return useQuery({
    queryKey: ['loans', organizationId, 'summary'],
    queryFn: () => unwrap(api.GET('/api/v1/loans/summary')),
    enabled: enabled && !!organizationId,
    staleTime: 60 * 1000,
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
    mutationFn: ({ paymentId, plan }: { paymentId: string; plan?: LoanPlanRequest | null }) =>
      unwrap(
        api.DELETE('/api/v1/loans/{id}/payments/{paymentId}', {
          params: { path: { id: loanId, paymentId } },
          ...(plan ? { body: { plan } } : {}),
        }),
      ),
    onSuccess: () => refresh(),
  });
};

export const useRecordLoanPrepayment = (loanId: string) => {
  const refresh = useRefreshLoans();
  return useIdempotentMutation(
    (input: RecordLoanPrepaymentRequest, idempotencyKey) =>
      unwrap(
        api.POST('/api/v1/loans/{id}/prepayments', {
          params: { path: { id: loanId }, header: { 'Idempotency-Key': idempotencyKey } },
          body: input,
        }),
      ),
    { onSuccess: () => refresh() },
  );
};

export const useRecordLoanDiscount = (loanId: string) => {
  const refresh = useRefreshLoans();
  return useIdempotentMutation(
    (input: RecordLoanDiscountRequest, idempotencyKey) =>
      unwrap(
        api.POST('/api/v1/loans/{id}/discounts', {
          params: { path: { id: loanId }, header: { 'Idempotency-Key': idempotencyKey } },
          body: input,
        }),
      ),
    { onSuccess: () => refresh() },
  );
};

export const useDeleteLoanDiscount = (loanId: string) => {
  const refresh = useRefreshLoans();
  return useMutation({
    mutationFn: ({ discountId, plan }: { discountId: string; plan?: LoanPlanRequest | null }) =>
      unwrap(
        api.DELETE('/api/v1/loans/{id}/discounts/{discountId}', {
          params: { path: { id: loanId, discountId } },
          ...(plan ? { body: { plan } } : {}),
        }),
      ),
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
