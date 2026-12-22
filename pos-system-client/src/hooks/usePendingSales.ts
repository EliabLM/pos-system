import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import type { PendingSale } from '@pos/dto-types';
import type { CreateSaleInput } from '@/actions/sale/sale.schemas';
import { useIdempotentMutation } from '@/hooks/useIdempotentMutation';
import { api } from '@/lib/api/client';
import { callApi as call } from '@/lib/api/call';
import { PENDING_SALES_SHOWN, toPendingSaleRequest } from '@/lib/api/pending-sales';
import { liveQuery } from '@/lib/refresh';
import { useStore } from '@/store';

const PENDING_SALES = ['pending-sales'] as const;

export type PendingSaleView = PendingSale;

export const usePendingSales = (enabled = true) => {
  const user = useStore((state) => state.user);
  return useQuery({
    queryKey: [...PENDING_SALES, user?.organizationId],
    queryFn: async () =>
      (await call(api.GET('/api/v1/pending-sales', { params: { query: { limit: PENDING_SALES_SHOWN } } }))).data,
    enabled: enabled && !!user?.organizationId,
    ...liveQuery('sale'),
  });
};

export const useRequestSaleApproval = () => {
  const queryClient = useQueryClient();
  return useIdempotentMutation(
    (input: CreateSaleInput, key: string) =>
      call(
        api.POST('/api/v1/pending-sales', {
          params: { header: { 'Idempotency-Key': key } },
          body: toPendingSaleRequest(input),
        }),
      ),
    {
      keyOf: toPendingSaleRequest,
      onSettled: () => queryClient.invalidateQueries({ queryKey: PENDING_SALES }),
    },
  );
};

export const useWithdrawPendingSale = () => {
  const queryClient = useQueryClient();
  return useIdempotentMutation(
    (id: string, key: string) =>
      call(
        api.POST('/api/v1/pending-sales/{id}/withdraw', {
          params: { path: { id }, header: { 'Idempotency-Key': key } },
        }),
      ),
    {
      onSuccess: () => toast.success('Solicitud retirada: la venta quedó cancelada'),
      onError: (error) => toast.error(error.message),
      onSettled: () => queryClient.invalidateQueries({ queryKey: PENDING_SALES }),
    },
  );
};

export const useSalesToApprove = () => {
  const user = useStore((state) => state.user);
  return useQuery({
    queryKey: [...PENDING_SALES, 'to-approve', user?.organizationId],
    queryFn: async () =>
      (
        await call(
          api.GET('/api/v1/pending-sales', { params: { query: { status: 'PENDING', limit: PENDING_SALES_SHOWN } } }),
        )
      ).data,
    enabled: user?.role === 'OWNER',
    ...liveQuery('sale'),
  });
};

export const useSalesToApproveCount = () => {
  const user = useStore((state) => state.user);
  return useQuery({
    queryKey: [...PENDING_SALES, 'count', user?.organizationId],
    queryFn: async () => (await call(api.GET('/api/v1/pending-sales/count'))).pending,
    enabled: user?.role === 'OWNER',
    ...liveQuery('sale'),
  });
};

const DECIDED = { approve: 'Venta aprobada y registrada', reject: 'Venta rechazada' } as const;

export const useDecidePendingSale = () => {
  const queryClient = useQueryClient();
  return useIdempotentMutation(
    async ({ id, decision }: { id: string; decision: 'approve' | 'reject' }, key: string) => {
      const params = { path: { id }, header: { 'Idempotency-Key': key } };
      await call(
        decision === 'approve'
          ? api.POST('/api/v1/pending-sales/{id}/approve', { params })
          : api.POST('/api/v1/pending-sales/{id}/reject', { params }),
      );
      return DECIDED[decision];
    },
    {
      onSuccess: (message) => toast.success(message),
      onError: (error) => toast.error(error.message),
      onSettled: () => queryClient.invalidateQueries(),
    },
  );
};
