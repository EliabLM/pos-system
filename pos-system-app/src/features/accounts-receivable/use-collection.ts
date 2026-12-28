import { unwrap } from '@pos/api-client';
import { useMutation, useQuery } from '@tanstack/react-query';

import { api, queryClient } from '@/features/session/app-session';

const ROOT = ['collection-message'] as const;
const key = (customerId: string | null) => [...ROOT, customerId] as const;

export const refreshCollection = () =>
  void queryClient.refetchQueries({ queryKey: ROOT, type: 'active' }, { cancelRefetch: false });

export const useCollectionMessage = (customerId: string | null) =>
  useQuery({
    queryKey: key(customerId),
    enabled: customerId !== null,
    queryFn: ({ signal }) =>
      unwrap(api.GET('/api/v1/accounts-receivable/customers/{id}/collection-message', { params: { path: { id: customerId ?? '' } }, signal })),
    staleTime: 0,
    refetchOnMount: 'always',
    retry: false,
  });

export const useRecordCollectionOpened = (customerId: string) =>
  useMutation({
    mutationFn: () =>
      unwrap(api.POST('/api/v1/accounts-receivable/customers/{id}/collection-message/opened', { params: { path: { id: customerId } } })),
    onSettled: () => queryClient.invalidateQueries({ queryKey: key(customerId) }),
  });
