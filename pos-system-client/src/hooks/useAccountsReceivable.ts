import { useCallback, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { unwrap } from '@pos/api-client';
import type {
  AccountsReceivable,
  CreateCustomerOpeningBalanceRequest,
  CustomerAccount,
  CustomerOpeningBalance,
  CustomerPaymentAllocation,
  SplitCustomerPaymentRequest,
  UpdateCustomerOpeningBalanceRequest,
} from '@pos/dto-types';
import { useIdempotentMutation } from '@/hooks/useIdempotentMutation';
import { api } from '@/lib/api/client';
import { fetchReportExcel, saveFile } from '@/lib/api/report-download';
import { liveQuery } from '@/lib/refresh';
import { useStore } from '@/store';
import { excelWrittenOffToast } from '@/app/dashboard/accounts-receivable/features/written-off-list';

export type AccountsReceivableView = AccountsReceivable;

export const useAccountsReceivable = ({
  storeId,
  search,
  enabled = true,
}: {
  storeId?: string | undefined;
  search?: string | undefined;
  enabled?: boolean;
}) => {
  const organizationId = useStore((state) => state.user?.organizationId);
  const query = search?.trim() ?? '';
  return useQuery({
    queryKey: ['sales', organizationId, 'accounts-receivable', storeId ?? null, query],
    queryFn: () =>
      unwrap(
        api.GET('/api/v1/accounts-receivable', {
          params: { query: { ...(storeId ? { storeId } : {}), ...(query ? { search: query } : {}) } },
        }),
      ),
    enabled: !!organizationId && enabled,
    placeholderData: keepPreviousData,
    ...liveQuery('dashboard'),
  });
};

export const useWrittenOffReceivables = ({
  storeId,
  search,
  enabled = true,
}: {
  storeId?: string | undefined;
  search?: string | undefined;
  enabled?: boolean;
}) => {
  const organizationId = useStore((state) => state.user?.organizationId);
  const query = search?.trim() ?? '';
  return useQuery({
    queryKey: ['sales', organizationId, 'accounts-receivable', 'written-off', storeId ?? null, query],
    queryFn: () =>
      unwrap(
        api.GET('/api/v1/accounts-receivable/written-off', {
          params: { query: { ...(storeId ? { storeId } : {}), ...(query ? { search: query } : {}) } },
        }),
      ),
    enabled: !!organizationId && enabled,
    placeholderData: keepPreviousData,
    ...liveQuery('dashboard'),
  });
};

export const useAccountsReceivableExcel = (storeId?: string | undefined, report: 'receivables.debts' | 'receivables.written_off' = 'receivables.debts') => {
  const [isDownloading, setIsDownloading] = useState(false);

  const download = useCallback(async () => {
    setIsDownloading(true);
    try {
      const file = await fetchReportExcel({ report, ...(storeId ? { storeId } : {}) });
      saveFile(file);
      toast.success(
        report === 'receivables.written_off'
          ? excelWrittenOffToast(file.fileName)
          : `Se descargó ${file.fileName}: una fila por venta o saldo inicial con saldo, y el total.`,
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo preparar el Excel. Inténtalo de nuevo.');
    } finally {
      setIsDownloading(false);
    }
  }, [storeId, report]);

  return { download, isDownloading };
};

export type CustomerAccountView = CustomerAccount;

export const WITHOUT_CUSTOMER_TARGET = 'sin-cliente';

export const useCustomerAccount = (target: string, enabled = true) => {
  const organizationId = useStore((state) => state.user?.organizationId);
  return useQuery({
    queryKey: ['sales', organizationId, 'accounts-receivable', 'account', target],
    queryFn: () =>
      target === WITHOUT_CUSTOMER_TARGET
        ? unwrap(api.GET('/api/v1/accounts-receivable/without-customer'))
        : unwrap(api.GET('/api/v1/accounts-receivable/customers/{id}', { params: { path: { id: target } } })),
    enabled: !!organizationId && !!target && enabled,
    ...liveQuery('dashboard'),
  });
};

export type CustomerPaymentAllocationView = CustomerPaymentAllocation;
export type SplitCustomerPaymentInput = SplitCustomerPaymentRequest;

export const useCustomerPaymentAllocation = (customerId: string, amount: number | null) => {
  const organizationId = useStore((state) => state.user?.organizationId);
  return useQuery({
    queryKey: ['sales', organizationId, 'accounts-receivable', 'allocation', customerId, amount],
    queryFn: () =>
      unwrap(
        api.GET('/api/v1/accounts-receivable/customers/{id}/payment-allocation', {
          params: { path: { id: customerId }, query: { amount: amount ?? 0 } },
        }),
      ),
    enabled: !!organizationId && !!customerId && amount !== null,
    staleTime: 0,
    retry: false,
    placeholderData: (previous) => previous,
  });
};

export const useRecordSplitCustomerPayment = (customerId: string) => {
  const queryClient = useQueryClient();
  const organizationId = useStore((state) => state.user?.organizationId);
  return useIdempotentMutation(
    (input: SplitCustomerPaymentInput, idempotencyKey) =>
      unwrap(
        api.POST('/api/v1/accounts-receivable/customers/{id}/payments', {
          params: { path: { id: customerId }, header: { 'Idempotency-Key': idempotencyKey } },
          body: input,
        }),
      ),
    {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: ['sales', organizationId] });
        queryClient.invalidateQueries({ queryKey: ['shifts'] });
      },
    },
  );
};

export type CustomerOpeningBalanceView = CustomerOpeningBalance;

const openingBalanceKey = (organizationId: string | undefined, id: string) => [
  'sales',
  organizationId,
  'accounts-receivable',
  'opening-balance',
  id,
];

export const useCustomerOpeningBalance = (id: string) => {
  const organizationId = useStore((state) => state.user?.organizationId);
  return useQuery({
    queryKey: openingBalanceKey(organizationId, id),
    queryFn: () => unwrap(api.GET('/api/v1/accounts-receivable/opening-balances/{id}', { params: { path: { id } } })),
    enabled: !!organizationId && !!id,
    ...liveQuery('dashboard'),
  });
};

const useRefreshReceivable = () => {
  const queryClient = useQueryClient();
  const organizationId = useStore((state) => state.user?.organizationId);
  return (balance?: CustomerOpeningBalance) => {
    if (balance) queryClient.setQueryData(openingBalanceKey(organizationId, balance.id), balance);
    void queryClient.invalidateQueries({ queryKey: ['sales', organizationId, 'accounts-receivable'] });
    void queryClient.invalidateQueries({ queryKey: ['customers', organizationId] });
  };
};

export const useRereadCustomerOpeningBalance = (id: string) => {
  const queryClient = useQueryClient();
  const organizationId = useStore((state) => state.user?.organizationId);
  return () => queryClient.refetchQueries({ queryKey: openingBalanceKey(organizationId, id) }, { throwOnError: true });
};

export const useCreateCustomerOpeningBalance = () => {
  const refresh = useRefreshReceivable();
  return useIdempotentMutation(
    async (input: CreateCustomerOpeningBalanceRequest, idempotencyKey) =>
      unwrap(
        api.POST('/api/v1/accounts-receivable/opening-balances', {
          params: { header: { 'Idempotency-Key': idempotencyKey } },
          body: input,
        }),
      ),
    { onSuccess: (created) => refresh(created) },
  );
};

export const useUpdateCustomerOpeningBalance = (id: string) => {
  const refresh = useRefreshReceivable();
  return useMutation({
    mutationFn: (changes: UpdateCustomerOpeningBalanceRequest) =>
      unwrap(api.PATCH('/api/v1/accounts-receivable/opening-balances/{id}', { params: { path: { id } }, body: changes })),
    onSuccess: (updated) => refresh(updated),
  });
};

export const useDeleteCustomerOpeningBalance = (id: string) => {
  const queryClient = useQueryClient();
  const organizationId = useStore((state) => state.user?.organizationId);
  const refresh = useRefreshReceivable();
  return useMutation({
    mutationFn: () => unwrap(api.DELETE('/api/v1/accounts-receivable/opening-balances/{id}', { params: { path: { id } } })),
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: openingBalanceKey(organizationId, id) });
      refresh();
    },
  });
};

export const useCollectionMessage = (customerId: string | null) => {
  const organizationId = useStore((state) => state.user?.organizationId);
  return useQuery({
    queryKey: ['sales', organizationId, 'accounts-receivable', 'collection-message', customerId],
    queryFn: () =>
      unwrap(
        api.GET('/api/v1/accounts-receivable/customers/{id}/collection-message', {
          params: { path: { id: customerId ?? '' } },
        }),
      ),
    enabled: !!organizationId && !!customerId,
    staleTime: 0,
    refetchOnMount: 'always',
    retry: false,
  });
};

export const useRecordCollectionOpened = (customerId: string) => {
  const queryClient = useQueryClient();
  const organizationId = useStore((state) => state.user?.organizationId);
  return useMutation({
    mutationFn: () =>
      unwrap(
        api.POST('/api/v1/accounts-receivable/customers/{id}/collection-message/opened', {
          params: { path: { id: customerId } },
        }),
      ),
    onSettled: () =>
      queryClient.invalidateQueries({
        queryKey: ['sales', organizationId, 'accounts-receivable', 'collection-message', customerId],
      }),
  });
};

export interface OpeningBalancePaymentInput {
  paymentMethodId: string;
  amount: number;
  reference: string | null;
  notes: string | null;
}

export interface OpeningBalancePaymentChanges {
  amount: number;
  reference: string | null;
  notes: string | null;
}

const useRefreshAfterAbono = () => {
  const queryClient = useQueryClient();
  const refresh = useRefreshReceivable();
  return (balance: CustomerOpeningBalance) => {
    refresh(balance);
    void queryClient.invalidateQueries({ queryKey: ['shifts'] });
  };
};

export const useAddOpeningBalancePayment = (id: string) =>
  useIdempotentMutation(
    (input: OpeningBalancePaymentInput, idempotencyKey) =>
      unwrap(
        api.POST('/api/v1/accounts-receivable/opening-balances/{id}/payments', {
          params: { path: { id }, header: { 'Idempotency-Key': idempotencyKey } },
          body: input,
        }),
      ),
    { onSuccess: useRefreshAfterAbono() },
  );

export const useUpdateOpeningBalancePayment = (id: string) =>
  useIdempotentMutation(
    ({ paymentId, changes }: { paymentId: string; changes: OpeningBalancePaymentChanges }, idempotencyKey) =>
      unwrap(
        api.PATCH('/api/v1/accounts-receivable/opening-balances/{id}/payments/{paymentId}', {
          params: { path: { id, paymentId }, header: { 'Idempotency-Key': idempotencyKey } },
          body: changes,
        }),
      ),
    { onSuccess: useRefreshAfterAbono() },
  );

export const useDeleteOpeningBalancePayment = (id: string) =>
  useIdempotentMutation(
    (paymentId: string, idempotencyKey) =>
      unwrap(
        api.DELETE('/api/v1/accounts-receivable/opening-balances/{id}/payments/{paymentId}', {
          params: { path: { id, paymentId }, header: { 'Idempotency-Key': idempotencyKey } },
        }),
      ),
    { onSuccess: useRefreshAfterAbono() },
  );
