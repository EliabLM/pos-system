import { unwrap } from '@pos/api-client';
import type { RecordSplitSupplierPaymentRequest } from '@pos/dto-types';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';

import { api, queryClient } from '@/features/session/app-session';
import { isOutcomeUnknown, useIdempotentMutation } from '@/features/session/idempotent-mutation';

const PAGE_SIZE = 20;

const ROOT = ['purchases', 'accounts-payable'] as const;

export const askPayablesAgain = () => queryClient.invalidateQueries({ queryKey: ROOT });

export const rereadPayables = () => queryClient.refetchQueries({ queryKey: ['purchases'] }, { throwOnError: true });

export const refreshPayablesSummary = () =>
  void queryClient.refetchQueries({ queryKey: [...ROOT, 'summary'], type: 'active' }, { cancelRefetch: false });

export const usePayablesSummary = (enabled = true) =>
  useQuery({
    queryKey: [...ROOT, 'summary'],
    enabled,
    queryFn: () => unwrap(api.GET('/api/v1/accounts-payable')),
  });

export const usePayableSuppliers = () =>
  useInfiniteQuery({
    queryKey: [...ROOT, 'suppliers'],
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET('/api/v1/accounts-payable/suppliers', {
          params: { query: { limit: PAGE_SIZE, ...(pageParam ? { cursor: pageParam } : {}) } },
        }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.pageInfo.nextCursor,
  });

export const useSupplierAccount = (id: string) =>
  useQuery({
    queryKey: [...ROOT, 'supplier', id],
    queryFn: () => unwrap(api.GET('/api/v1/suppliers/{id}/accounts-payable', { params: { path: { id } } })),
  });

export const usePaymentAllocation = (supplierId: string, amount: number | null, paymentDate: string | null) =>
  useQuery({
    queryKey: [...ROOT, 'allocation', supplierId, amount, paymentDate],
    queryFn: ({ signal }) =>
      unwrap(
        api.GET('/api/v1/suppliers/{id}/payment-allocation', {
          params: { path: { id: supplierId }, query: { amount: amount ?? 0, ...(paymentDate ? { paymentDate } : {}) } },
          signal,
        }),
      ),
    enabled: amount !== null && paymentDate !== null,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });

export const useRecordSplitPayment = (supplierId: string) =>
  useIdempotentMutation(
    (body: RecordSplitSupplierPaymentRequest, key: string) =>
      unwrap(
        api.POST('/api/v1/suppliers/{id}/payments', {
          params: { path: { id: supplierId }, header: { 'Idempotency-Key': key } },
          body,
        }),
      ),
    {
      onSettled: (_, error) => {
        if (error && isOutcomeUnknown(error)) return;
        void queryClient.invalidateQueries({ queryKey: ['purchases'] });
      },
    },
  );
