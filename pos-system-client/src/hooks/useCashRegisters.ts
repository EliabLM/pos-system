import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createCashRegister, getCashRegisters, updateCashRegister } from '@/actions/cash-register';
import type { CreateCashRegisterInput, UpdateCashRegisterInput } from '@/actions/cash-register/cash-register.schemas';
import { useStore } from '@/store';

// Cajas de la organización: el propietario puede filtrar por tienda; el
// administrador solo recibe las de su tienda asignada.
export const useCashRegisters = (storeId?: string) => {
  const user = useStore((state) => state.user);

  return useQuery({
    queryKey: ['cash-registers', user?.organizationId, storeId],
    queryFn: async () => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada');
      }

      const response = await getCashRegisters(storeId);

      if (response.status !== 200) {
        throw new Error(response.message);
      }

      return response.data;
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
    mutationFn: async (input: CreateCashRegisterInput) => {
      const response = await createCashRegister(input);

      if (response.status !== 201) {
        throw new Error(response.message);
      }

      return response.data;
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
    mutationFn: async ({ cashRegisterId, input }: { cashRegisterId: string; input: UpdateCashRegisterInput }) => {
      const response = await updateCashRegister(cashRegisterId, input);

      if (response.status !== 200) {
        throw new Error(response.message);
      }

      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['cash-registers', user?.organizationId] });
    },
    onError: (error) => {
      console.error('Error actualizando la caja:', error);
    },
  });
};
