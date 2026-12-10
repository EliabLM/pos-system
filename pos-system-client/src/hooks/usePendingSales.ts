import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  approvePendingSale,
  getPendingSales,
  getSalesToApprove,
  getSalesToApproveCount,
  rejectPendingSale,
  requestSaleApproval,
  withdrawPendingSale,
} from '@/actions/pending-sale';
import type { CreateSaleInput } from '@/actions/sale/sale.schemas';
import { liveQuery } from '@/lib/refresh';
import { useStore } from '@/store';

const PENDING_SALES = ['pending-sales'] as const;

/**
 * Ventas pendientes de aprobación (#326): an administrator's own, every one for
 * the owner. They stay up to date on their own, as the owner decides on them.
 */
export const usePendingSales = (enabled = true) => {
  const user = useStore((state) => state.user);
  return useQuery({
    queryKey: [...PENDING_SALES, user?.organizationId],
    queryFn: async () => {
      const response = await getPendingSales();
      if (response.status !== 200) throw new Error(response.message);
      return response.data ?? [];
    },
    enabled: enabled && !!user?.organizationId,
    ...liveQuery('sale'),
  });
};

/** Sends a sale short of stock for the owner's approval: nothing is collected or taken from stock. */
export const useRequestSaleApproval = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: CreateSaleInput) => {
      const response = await requestSaleApproval(input);
      if (response.status !== 201 || !response.data) throw new Error(response.message);
      return response.data;
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: PENDING_SALES }),
  });
};

/** Whoever asked for the approval withdraws it while it waits. */
export const useWithdrawPendingSale = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const response = await withdrawPendingSale(id);
      if (response.status !== 200) throw new Error(response.message);
      return response.data;
    },
    onSuccess: () => toast.success('Solicitud retirada: la venta quedó cancelada'),
    onError: (error) => toast.error(error.message),
    onSettled: () => queryClient.invalidateQueries({ queryKey: PENDING_SALES }),
  });
};

/** The sales waiting for the owner, up to date on their own (bandeja «Ventas por aprobar», #327). */
export const useSalesToApprove = () => {
  const user = useStore((state) => state.user);
  return useQuery({
    queryKey: [...PENDING_SALES, 'to-approve', user?.organizationId],
    queryFn: async () => {
      const response = await getSalesToApprove();
      if (response.status !== 200) throw new Error(response.message);
      return response.data ?? [];
    },
    enabled: user?.role === 'OWNER',
    ...liveQuery('sale'),
  });
};

/** How many sales wait for the owner: the counter of the menu. */
export const useSalesToApproveCount = () => {
  const user = useStore((state) => state.user);
  return useQuery({
    queryKey: [...PENDING_SALES, 'count', user?.organizationId],
    queryFn: async () => {
      const response = await getSalesToApproveCount();
      if (response.status !== 200) throw new Error(response.message);
      return response.data ?? 0;
    },
    enabled: user?.role === 'OWNER',
    ...liveQuery('sale'),
  });
};

/** The owner approves or rejects a pending sale. Approving moves sales, stock and the shift's cash. */
export const useDecidePendingSale = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, decision }: { id: string; decision: 'approve' | 'reject' }) => {
      const response = await (decision === 'approve' ? approvePendingSale : rejectPendingSale)(id);
      if (response.status !== 200) throw new Error(response.message);
      return response.message;
    },
    onSuccess: (message) => toast.success(message),
    onError: (error) => toast.error(error.message),
    // Approving changes sales, stock, movements and shifts: ask for everything again.
    onSettled: () => queryClient.invalidateQueries(),
  });
};
