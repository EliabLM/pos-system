import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreateCashRegisterRequest, UpdateCashRegisterRequest } from '@pos/dto-types';
import { api } from '@/lib/api/client';
import { callApi as call } from '@/lib/api/call';
import { fetchAllPages } from '@/lib/api/catalog';
import { toCashRegistersQuery, toWebCashRegister } from '@/lib/api/configuration';
import { useStore } from '@/store';

export const useCashRegisters = (storeId?: string) => {
  const user = useStore((state) => state.user);

  return useQuery({
    queryKey: ['cash-registers', user?.organizationId, storeId],
    queryFn: async () => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada');
      }

      const registers = await fetchAllPages((cursor) =>
        call(api.GET('/api/v1/cash-registers', { params: { query: toCashRegistersQuery(storeId, cursor) } })),
      );
      return registers.map(toWebCashRegister);
    },
    enabled: !!user?.organizationId,
    staleTime: 60 * 1000,
    gcTime: 5 * 60 * 1000,
  });
};

export const useCreateCashRegister = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: async (input: CreateCashRegisterRequest) => {
      return call(api.POST('/api/v1/cash-registers', { body: input }));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['cash-registers', user?.organizationId] });
    },
    onError: (error) => {
      console.error('Error creando la caja:', error);
    },
  });
};

export const useUpdateCashRegister = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: async ({ cashRegisterId, input }: { cashRegisterId: string; input: UpdateCashRegisterRequest }) => {
      return call(
        api.PATCH('/api/v1/cash-registers/{id}', { params: { path: { id: cashRegisterId } }, body: input }),
      );
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['cash-registers', user?.organizationId] });
    },
    onError: (error) => {
      console.error('Error actualizando la caja:', error);
    },
  });
};
