import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { unwrap } from '@pos/api-client';
import type { AccountsReceivable, CustomerAccount } from '@pos/dto-types';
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
