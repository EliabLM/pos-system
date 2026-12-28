import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { unwrap } from '@pos/api-client';
import type {
  AccountsReceivable,
  CustomerAccount,
  CustomerPaymentAllocation,
  SplitCustomerPaymentRequest,
} from '@pos/dto-types';
import { useIdempotentMutation } from '@/hooks/useIdempotentMutation';
import { api } from '@/lib/api/client';
import { liveQuery } from '@/lib/refresh';
import { useStore } from '@/store';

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
