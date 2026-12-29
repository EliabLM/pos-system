import { unwrap } from '@pos/api-client';
import type { CustomerOpeningBalance, Sale, WriteOffRequest } from '@pos/dto-types';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';

import { api, queryClient } from '@/features/session/app-session';
import { useIdempotentMutation } from '@/features/session/idempotent-mutation';

const ROOT = ['accounts-receivable'] as const;

const refresh = () => {
  for (const queryKey of [ROOT, ['sales'], ['customer'], ['customers']]) void queryClient.invalidateQueries({ queryKey });
};

export const rereadWriteOff = () =>
  Promise.all([ROOT, ['sales'], ['customer']].map((queryKey) => queryClient.refetchQueries({ queryKey }, { throwOnError: true })));

const keepSale = (id: string) => (sale: Sale) => queryClient.setQueryData(['sales', 'detail', id], sale);
const keepOpening = (id: string) => (opening: CustomerOpeningBalance) => queryClient.setQueryData([...ROOT, 'opening', id], opening);

export const useWriteOffSale = (id: string) =>
  useIdempotentMutation(
    (body: WriteOffRequest, key: string) =>
      unwrap(api.POST('/api/v1/sales/{id}/write-off', { params: { path: { id }, header: { 'Idempotency-Key': key } }, body })),
    { onSuccess: keepSale(id), onSettled: refresh },
  );

export const useUndoSaleWriteOff = (id: string) =>
  useMutation({
    mutationFn: () => unwrap(api.DELETE('/api/v1/sales/{id}/write-off', { params: { path: { id } } })),
    onSuccess: keepSale(id),
    onSettled: refresh,
  });

export const useWriteOffOpening = (id: string) =>
  useIdempotentMutation(
    (body: WriteOffRequest, key: string) =>
      unwrap(
        api.POST('/api/v1/accounts-receivable/opening-balances/{id}/write-off', {
          params: { path: { id }, header: { 'Idempotency-Key': key } },
          body,
        }),
      ),
    { onSuccess: keepOpening(id), onSettled: refresh },
  );

export const useUndoOpeningWriteOff = (id: string) =>
  useMutation({
    mutationFn: () =>
      unwrap(api.DELETE('/api/v1/accounts-receivable/opening-balances/{id}/write-off', { params: { path: { id } } })),
    onSuccess: keepOpening(id),
    onSettled: refresh,
  });

export const useWrittenOff = ({ storeId, search }: { storeId: string | null; search: string }) =>
  useQuery({
    queryKey: [...ROOT, 'written-off', storeId, search],
    queryFn: ({ signal }) =>
      unwrap(
        api.GET('/api/v1/accounts-receivable/written-off', {
          params: { query: { ...(storeId ? { storeId } : {}), ...(search ? { search } : {}) } },
          signal,
        }),
      ),
    placeholderData: keepPreviousData,
  });
