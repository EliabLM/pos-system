import { ApiClientError, unwrap } from '@pos/api-client';
import type { CreateCustomerOpeningBalanceRequest, CustomerOpeningBalance, UpdateCustomerOpeningBalanceRequest } from '@pos/dto-types';
import { useMutation, useQuery } from '@tanstack/react-query';

import { api, queryClient } from '@/features/session/app-session';
import { isOutcomeUnknown, useIdempotentMutation } from '@/features/session/idempotent-mutation';
import { askReceivableAgain } from './use-accounts-receivable';

const ROOT = ['accounts-receivable'] as const;

const detailKey = (id: string) => [...ROOT, 'opening', id] as const;

const keep = (balance: CustomerOpeningBalance) => queryClient.setQueryData(detailKey(balance.id), balance);

const refresh = () => {
  void askReceivableAgain();
  void queryClient.invalidateQueries({ queryKey: ['customers'] });
  void queryClient.invalidateQueries({ queryKey: ['customer'] });
};

export const useCustomerLookup = (search: string) =>
  useQuery({
    queryKey: ['customers', 'opening-balance', search],
    enabled: search.length > 0,
    queryFn: async ({ signal }) =>
      (await unwrap(api.GET('/api/v1/customers', { params: { query: { limit: 8, status: 'all', search } }, signal }))).data,
  });

export const useCreateOpeningBalance = () =>
  useIdempotentMutation(
    (body: CreateCustomerOpeningBalanceRequest, key: string) =>
      unwrap(api.POST('/api/v1/accounts-receivable/opening-balances', { params: { header: { 'Idempotency-Key': key } }, body })),
    {
      onSuccess: keep,
      onSettled: (_, error) => {
        if (error && isOutcomeUnknown(error)) return;
        refresh();
      },
    },
  );

export const useUpdateOpeningBalance = (id: string) =>
  useMutation({
    mutationFn: (changes: UpdateCustomerOpeningBalanceRequest) =>
      unwrap(api.PATCH('/api/v1/accounts-receivable/opening-balances/{id}', { params: { path: { id } }, body: changes })),
    onSuccess: keep,
    onSettled: refresh,
  });

export const useDeleteOpeningBalance = (id: string) =>
  useMutation({
    mutationFn: async () => {
      try {
        await unwrap(api.DELETE('/api/v1/accounts-receivable/opening-balances/{id}', { params: { path: { id } } }));
      } catch (error) {
        if (!(error instanceof ApiClientError && error.status === 404)) throw error;
      }
    },
    onSuccess: () => queryClient.removeQueries({ queryKey: detailKey(id) }),
    onSettled: refresh,
  });
