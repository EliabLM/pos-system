import { useQuery } from '@tanstack/react-query';
import { unwrap } from '@pos/api-client';
import type { AccountsPayableSummary, SupplierAccount, SupplierBalance } from '@pos/dto-types';
import { api } from '@/lib/api/client';
import { useStore } from '@/store';

export type AccountsPayableView = AccountsPayableSummary;
export type SupplierBalanceView = SupplierBalance;
export type SupplierAccountView = SupplierAccount;

const PAGE_LIMIT = 20;

const useScope = () => useStore((state) => state.user?.organizationId);

export const useAccountsPayableSummary = () => {
  const organizationId = useScope();
  return useQuery({
    queryKey: ['purchases', organizationId, 'accounts-payable', 'summary'],
    queryFn: () => unwrap(api.GET('/api/v1/accounts-payable')),
    enabled: !!organizationId,
    staleTime: 60 * 1000,
  });
};

export const useSuppliersWithBalance = (cursor: string | undefined) => {
  const organizationId = useScope();
  return useQuery({
    queryKey: ['purchases', organizationId, 'accounts-payable', 'suppliers', cursor ?? null],
    queryFn: () =>
      unwrap(
        api.GET('/api/v1/accounts-payable/suppliers', {
          params: { query: { limit: PAGE_LIMIT, ...(cursor ? { cursor } : {}) } },
        }),
      ),
    enabled: !!organizationId,
    staleTime: 60 * 1000,
    placeholderData: (previous) => previous,
  });
};

export const useSupplierAccount = (supplierId: string) => {
  const organizationId = useScope();
  return useQuery({
    queryKey: ['purchases', organizationId, 'accounts-payable', 'supplier', supplierId],
    queryFn: () => unwrap(api.GET('/api/v1/suppliers/{id}/accounts-payable', { params: { path: { id: supplierId } } })),
    enabled: !!organizationId && !!supplierId,
    staleTime: 60 * 1000,
  });
};
