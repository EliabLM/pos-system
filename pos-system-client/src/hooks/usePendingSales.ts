import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { getPendingSales, requestSaleApproval, withdrawPendingSale } from '@/actions/pending-sale';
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
