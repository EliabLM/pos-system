import { unwrap } from '@pos/api-client';
import type {
  CustomerOpeningBalance,
  CustomerOpeningBalancePaymentRequest,
  SplitCustomerPaymentRequest,
  UpdateCustomerOpeningBalancePaymentRequest,
} from '@pos/dto-types';
import { keepPreviousData, useQuery } from '@tanstack/react-query';

import { api, queryClient } from '@/features/session/app-session';
import { isOutcomeUnknown, useIdempotentMutation } from '@/features/session/idempotent-mutation';
import { WITHOUT_CUSTOMER_TARGET } from './figures';

const ROOT = ['accounts-receivable'] as const;

export const askReceivableAgain = () => queryClient.invalidateQueries({ queryKey: ROOT });

export const useAccountsReceivable = ({ storeId, search }: { storeId: string | null; search: string }) =>
  useQuery({
    queryKey: [...ROOT, 'list', storeId, search],
    queryFn: ({ signal }) =>
      unwrap(
        api.GET('/api/v1/accounts-receivable', {
          params: { query: { ...(storeId ? { storeId } : {}), ...(search ? { search } : {}) } },
          signal,
        }),
      ),
    placeholderData: keepPreviousData,
  });

export const useCustomerAccount = (target: string, enabled = true) =>
  useQuery({
    queryKey: [...ROOT, 'account', target],
    enabled: enabled && target !== '',
    queryFn: ({ signal }) =>
      target === WITHOUT_CUSTOMER_TARGET
        ? unwrap(api.GET('/api/v1/accounts-receivable/without-customer', { signal }))
        : unwrap(api.GET('/api/v1/accounts-receivable/customers/{id}', { params: { path: { id: target } }, signal })),
  });

export const useCustomerAllocation = (customerId: string, amount: number | null) =>
  useQuery({
    queryKey: [...ROOT, 'allocation', customerId, amount],
    queryFn: ({ signal }) =>
      unwrap(
        api.GET('/api/v1/accounts-receivable/customers/{id}/payment-allocation', {
          params: { path: { id: customerId }, query: { amount: amount ?? 0 } },
          signal,
        }),
      ),
    enabled: amount !== null,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });

const afterAbono = (error: Error | null) => {
  if (error && isOutcomeUnknown(error)) return;
  void queryClient.invalidateQueries({ queryKey: ROOT });
  void queryClient.invalidateQueries({ queryKey: ['shift'] });
  void queryClient.invalidateQueries({ queryKey: ['sales'] });
  void queryClient.invalidateQueries({ queryKey: ['customer'] });
};

export const rereadAbonos = () => queryClient.refetchQueries({ queryKey: ROOT }, { throwOnError: true });

export const useRecordSplitAbono = (customerId: string) =>
  useIdempotentMutation(
    (body: SplitCustomerPaymentRequest, key: string) =>
      unwrap(
        api.POST('/api/v1/accounts-receivable/customers/{id}/payments', {
          params: { path: { id: customerId }, header: { 'Idempotency-Key': key } },
          body,
        }),
      ),
    { onSettled: (_, error) => afterAbono(error) },
  );

export const useOpeningBalance = (id: string) =>
  useQuery({
    queryKey: [...ROOT, 'opening', id],
    queryFn: ({ signal }) =>
      unwrap(api.GET('/api/v1/accounts-receivable/opening-balances/{id}', { params: { path: { id } }, signal })),
  });

const showOpening = (id: string) => (saved: CustomerOpeningBalance) => queryClient.setQueryData([...ROOT, 'opening', id], saved);

export const useAddOpeningPayment = (id: string) =>
  useIdempotentMutation(
    (body: CustomerOpeningBalancePaymentRequest, key: string) =>
      unwrap(
        api.POST('/api/v1/accounts-receivable/opening-balances/{id}/payments', {
          params: { path: { id }, header: { 'Idempotency-Key': key } },
          body,
        }),
      ),
    { onSuccess: showOpening(id), onSettled: (_, error) => afterAbono(error) },
  );

export const useUpdateOpeningPayment = (id: string, paymentId: string) =>
  useIdempotentMutation(
    (body: UpdateCustomerOpeningBalancePaymentRequest, key: string) =>
      unwrap(
        api.PATCH('/api/v1/accounts-receivable/opening-balances/{id}/payments/{paymentId}', {
          params: { path: { id, paymentId }, header: { 'Idempotency-Key': key } },
          body,
        }),
      ),
    { onSuccess: showOpening(id), onSettled: (_, error) => afterAbono(error) },
  );

export const useDeleteOpeningPayment = (id: string) =>
  useIdempotentMutation(
    (paymentId: string, key: string) =>
      unwrap(
        api.DELETE('/api/v1/accounts-receivable/opening-balances/{id}/payments/{paymentId}', {
          params: { path: { id, paymentId }, header: { 'Idempotency-Key': key } },
        }),
      ),
    { onSuccess: showOpening(id), onSettled: (_, error) => afterAbono(error) },
  );
