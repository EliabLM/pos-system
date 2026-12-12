import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import {
  createStore,
  updateStore,
  getStores,
  getStoreById,
  softDeleteStore,
} from '@/actions/store';
import type { CreateStoreInput, UpdateStoreInput } from '@/actions/store/store.schemas';
import { useStore } from '@/store';

const invalidateCashRegisters = (queryClient: QueryClient, organizationId?: string | null) =>
  queryClient.invalidateQueries({ queryKey: ['cash-registers', organizationId] });

export const useStores = (
  isActive?: boolean,
  includeDeleted: boolean = false
) => {
  const user = useStore((state) => state.user);

  return useQuery({
    queryKey: ['stores', user?.organizationId, isActive, includeDeleted],
    queryFn: async () => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada');
      }

      const response = await getStores(isActive, includeDeleted);

      if (response.status !== 200) {
        throw new Error(response.message);
      }

      return response.data;
    },
    enabled: !!user?.organizationId,
    staleTime: 5 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
  });
};

export const useStoreById = (storeId: string) => {
  return useQuery({
    queryKey: ['store', storeId],
    queryFn: async () => {
      if (!storeId) {
        throw new Error('ID de tienda requerido');
      }

      const response = await getStoreById(storeId);

      if (response.status !== 200) {
        throw new Error(response.message);
      }

      return response.data;
    },
    enabled: !!storeId,
    staleTime: 3 * 60 * 1000,
    gcTime: 5 * 60 * 1000,
  });
};

export const useCreateStore = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: async (storeData: CreateStoreInput) => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada');
      }

      const response = await createStore(storeData);

      if (response.status !== 201) {
        throw new Error(response.message);
      }

      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['stores', user?.organizationId],
      });
      invalidateCashRegisters(queryClient, user?.organizationId);
    },
    onError: (error) => {
      console.error('Error creando la tienda:', error);
    },
  });
};

export const useUpdateStore = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: async ({
      storeId,
      storeData,
    }: {
      storeId: string;
      storeData: UpdateStoreInput;
    }) => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada');
      }

      const response = await updateStore(storeId, storeData);

      if (response.status !== 200) {
        throw new Error(response.message);
      }

      return response.data;
    },
    onSuccess: (data, variables) => {
      queryClient.invalidateQueries({
        queryKey: ['stores', user?.organizationId],
      });
      queryClient.invalidateQueries({
        queryKey: ['store', variables.storeId],
      });
      invalidateCashRegisters(queryClient, user?.organizationId);
    },
    onError: (error) => {
      console.error('Error actualizando la tienda:', error);
    },
  });
};

export const useSoftDeleteStore = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: async ({ storeId }: { storeId: string }) => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada');
      }

      const response = await softDeleteStore(storeId);

      if (response.status !== 200) {
        throw new Error(response.message);
      }

      return response;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({
        queryKey: ['stores', user?.organizationId],
      });
      queryClient.invalidateQueries({
        queryKey: ['store', variables.storeId],
      });
      invalidateCashRegisters(queryClient, user?.organizationId);
    },
    onError: (error) => {
      console.error('Error eliminando la tienda:', error);
    },
  });
};

export const useActiveStores = () => {
  return useStores(true);
};

export const useAllStores = () => {
  return useStores();
};
