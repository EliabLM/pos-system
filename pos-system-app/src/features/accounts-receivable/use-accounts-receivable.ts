import { unwrap } from '@pos/api-client';
import { keepPreviousData, useQuery } from '@tanstack/react-query';

import { api, queryClient } from '@/features/session/app-session';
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
