import { useCallback, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { unwrap } from '@pos/api-client';
import type {
  AccountsPayableSummary,
  PaymentAllocation,
  RecordSplitSupplierPaymentRequest,
  SupplierAccount,
  SupplierBalance,
} from '@pos/dto-types';
import { useIdempotentMutation } from '@/hooks/useIdempotentMutation';
import { api } from '@/lib/api/client';
import { fetchReportExcel, saveFile } from '@/lib/api/report-download';
import { useStore } from '@/store';

export type AccountsPayableView = AccountsPayableSummary;
export type SupplierBalanceView = SupplierBalance;
export type SupplierAccountView = SupplierAccount;

const PAGE_LIMIT = 20;

const useScope = () => useStore((state) => state.user?.organizationId);

export const useAccountsPayableSummary = (enabled = true) => {
  const organizationId = useScope();
  return useQuery({
    queryKey: ['purchases', organizationId, 'accounts-payable', 'summary'],
    queryFn: () => unwrap(api.GET('/api/v1/accounts-payable')),
    enabled: enabled && !!organizationId,
    staleTime: 60 * 1000,
  });
};

export const useSuppliersWithBalance = (cursor: string | undefined) => {
  const organizationId = useScope();
  return useQuery({
    queryKey: ['purchases', organizationId, 'accounts-payable', 'suppliers', cursor ?? null],
    queryFn: () =>
      unwrap(
        api.GET('/api/v1/accounts-payable/suppliers', {
          params: { query: { limit: PAGE_LIMIT, ...(cursor ? { cursor } : {}) } },
        }),
      ),
    enabled: !!organizationId,
    staleTime: 60 * 1000,
    placeholderData: (previous) => previous,
  });
};

export const useSupplierAccount = (supplierId: string) => {
  const organizationId = useScope();
  return useQuery({
    queryKey: ['purchases', organizationId, 'accounts-payable', 'supplier', supplierId],
    queryFn: () => unwrap(api.GET('/api/v1/suppliers/{id}/accounts-payable', { params: { path: { id: supplierId } } })),
    enabled: !!organizationId && !!supplierId,
    staleTime: 60 * 1000,
  });
};

export const useAccountsPayableExcel = () => {
  const [isDownloading, setIsDownloading] = useState(false);

  const download = useCallback(async () => {
    setIsDownloading(true);
    try {
      const file = await fetchReportExcel({ report: 'payables.debts' });
      saveFile(file);
      toast.success(`Se descargó ${file.fileName}: una fila por compra o saldo inicial con saldo.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo preparar el Excel. Inténtalo de nuevo.');
    } finally {
      setIsDownloading(false);
    }
  }, []);

  return { download, isDownloading };
};

export type PaymentAllocationView = PaymentAllocation;
export type SplitPaymentInput = RecordSplitSupplierPaymentRequest;

export const usePaymentAllocation = (supplierId: string, amount: number | null, paymentDate: string | null) => {
  const organizationId = useScope();
  return useQuery({
    queryKey: ['purchases', organizationId, 'accounts-payable', 'allocation', supplierId, amount, paymentDate],
    queryFn: () =>
      unwrap(
        api.GET('/api/v1/suppliers/{id}/payment-allocation', {
          params: { path: { id: supplierId }, query: { amount: amount ?? 0, ...(paymentDate ? { paymentDate } : {}) } },
        }),
      ),
    enabled: !!organizationId && !!supplierId && amount !== null && paymentDate !== null,
    staleTime: 0,
    retry: false,
    placeholderData: (previous) => previous,
  });
};

export const useRecordSplitPayment = (supplierId: string) => {
  const queryClient = useQueryClient();
  const organizationId = useScope();
  return useIdempotentMutation(
    (input: SplitPaymentInput, idempotencyKey) =>
      unwrap(
        api.POST('/api/v1/suppliers/{id}/payments', {
          params: { path: { id: supplierId }, header: { 'Idempotency-Key': idempotencyKey } },
          body: input,
        }),
      ),
    {
      onSuccess: (result) => {
        queryClient.invalidateQueries({ queryKey: ['purchases', organizationId] });
        for (const payment of result.payments) queryClient.invalidateQueries({ queryKey: ['purchase', payment.purchaseId] });
      },
    },
  );
};
