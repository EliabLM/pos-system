import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import type { CreateStoreRequest, UpdateStoreRequest } from '@pos/dto-types';
import { api } from '@/lib/api/client';
import { callApi as call } from '@/lib/api/call';
import { fetchAllPages } from '@/lib/api/catalog';
import { toStoresQuery } from '@/lib/api/configuration';
import { useStore } from '@/store';

const invalidateCashRegisters = (queryClient: QueryClient, organizationId?: string | null) =>
  queryClient.invalidateQueries({ queryKey: ['cash-registers', organizationId] });

export const useStores = (
  isActive?: boolean,
  includeDeleted: boolean = false,
  enabled: boolean = true
) => {
  const user = useStore((state) => state.user);

  return useQuery({
    queryKey: ['stores', user?.organizationId, isActive, includeDeleted],
    queryFn: async () => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada');
      }

      return fetchAllPages((cursor) =>
        call(api.GET('/api/v1/stores', { params: { query: toStoresQuery(isActive, includeDeleted, cursor) } })),
      );
    },
    enabled: !!user?.organizationId && enabled,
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

      return call(api.GET('/api/v1/stores/{id}', { params: { path: { id: storeId } } }));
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
    mutationFn: async (storeData: CreateStoreRequest) => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada');
      }

      return call(api.POST('/api/v1/stores', { body: storeData }));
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
      storeData: UpdateStoreRequest;
    }) => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada');
      }

      return call(
        api.PATCH('/api/v1/stores/{id}', { params: { path: { id: storeId } }, body: storeData }),
      );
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

      return call(api.DELETE('/api/v1/stores/{id}', { params: { path: { id: storeId } } }));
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

export const useActiveStores = (options?: { enabled?: boolean }) => {
  return useStores(true, false, options?.enabled ?? true);
};

export const useAllStores = () => {
  return useStores();
};
