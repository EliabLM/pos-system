import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { unwrap } from '@pos/api-client';
import type { AccountsReceivable } from '@pos/dto-types';
import { api } from '@/lib/api/client';
import { liveQuery } from '@/lib/refresh';
import { useStore } from '@/store';

export type AccountsReceivableView = AccountsReceivable;

export const useAccountsReceivable = ({ storeId, search }: { storeId?: string | undefined; search?: string | undefined }) => {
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
    enabled: !!organizationId,
    placeholderData: keepPreviousData,
    ...liveQuery('dashboard'),
  });
};
