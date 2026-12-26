import { ApiClientError, unwrap } from '@pos/api-client';
import type { Loan, RecordLoanRequest, UpdateLoanRequest } from '@pos/dto-types';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';

import { api, queryClient, useKnownRole } from '@/features/session/app-session';
import { useIdempotentMutation } from '@/features/session/idempotent-mutation';

const LIST = ['loans', 'list'];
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

const refresh = (loan?: Loan) => {
  if (loan) queryClient.setQueryData(detailKey(loan.id), loan);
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
