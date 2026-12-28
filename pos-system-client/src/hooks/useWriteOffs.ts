import { useMutation, useQueryClient } from '@tanstack/react-query';
import { unwrap } from '@pos/api-client';
import type { CustomerOpeningBalance, Sale } from '@pos/dto-types';
import { useIdempotentMutation } from '@/hooks/useIdempotentMutation';
import { api } from '@/lib/api/client';
import { callSalesApi as call } from '@/lib/api/sales';
import { useStore } from '@/store';

const useRefreshAfterWriteOff = () => {
  const queryClient = useQueryClient();
  const organizationId = useStore((state) => state.user?.organizationId);
  return async (changed: { sale?: Sale; openingBalance?: CustomerOpeningBalance }) => {
    if (changed.sale) queryClient.setQueryData(['sale', changed.sale.id], changed.sale);
    if (changed.openingBalance) {
      queryClient.setQueryData(
        ['sales', organizationId, 'accounts-receivable', 'opening-balance', changed.openingBalance.id],
        changed.openingBalance,
      );
    }
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['sales', organizationId] }),
      queryClient.invalidateQueries({ queryKey: ['customers', organizationId] }),
      queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
    ]);
  };
};

export const useWriteOffSale = () => {
  const refresh = useRefreshAfterWriteOff();
  return useIdempotentMutation(
    ({ saleId, reason }: { saleId: string; reason: string }, key: string) =>
      call(
        api.POST('/api/v1/sales/{id}/write-off', {
          params: { path: { id: saleId }, header: { 'Idempotency-Key': key } },
          body: { reason },
        }),
      ),
    { onSuccess: (sale) => refresh({ sale }) },
  );
};

export const useUndoSaleWriteOff = () => {
  const refresh = useRefreshAfterWriteOff();
  return useMutation({
    mutationFn: (saleId: string) => call(api.DELETE('/api/v1/sales/{id}/write-off', { params: { path: { id: saleId } } })),
    onSuccess: (sale) => refresh({ sale }),
  });
};

export const useWriteOffOpeningBalance = () => {
  const refresh = useRefreshAfterWriteOff();
  return useIdempotentMutation(
    ({ id, reason }: { id: string; reason: string }, key: string) =>
      unwrap(
        api.POST('/api/v1/accounts-receivable/opening-balances/{id}/write-off', {
          params: { path: { id }, header: { 'Idempotency-Key': key } },
          body: { reason },
        }),
      ),
    { onSuccess: (openingBalance) => refresh({ openingBalance }) },
  );
};

export const useUndoOpeningBalanceWriteOff = () => {
  const refresh = useRefreshAfterWriteOff();
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(api.DELETE('/api/v1/accounts-receivable/opening-balances/{id}/write-off', { params: { path: { id } } })),
    onSuccess: (openingBalance) => refresh({ openingBalance }),
  });
};
