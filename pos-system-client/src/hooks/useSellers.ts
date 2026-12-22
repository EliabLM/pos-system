import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '@/lib/api/client';
import { callCatalogApi as call, CATALOG_PAGE_SIZE, fetchAllPages, toStatusQuery } from '@/lib/api/catalog';
import { useStore } from '@/store';

interface SellerFilters {
  search?: string;
  isActive?: boolean;
}

interface SellerPagination {
  page?: number;
  limit?: number;
}

interface UpdateSellerParams {
  sellerId: string;
  sellerData: { name?: string; isActive?: boolean };
}

const invalidateSellers = (queryClient: ReturnType<typeof useQueryClient>, organizationId?: string | null) => {
  queryClient.invalidateQueries({ queryKey: ['sellers', organizationId] });
  queryClient.invalidateQueries({ queryKey: ['sellers', 'active', organizationId] });
};

const fetchSellers = (filters: SellerFilters | undefined) =>
  fetchAllPages((cursor) =>
    call(
      api.GET('/api/v1/sellers', {
        params: {
          query: {
            status: toStatusQuery(filters?.isActive),
            search: filters?.search || undefined,
            cursor,
            limit: CATALOG_PAGE_SIZE,
          },
        },
      }),
    ),
  );

export const useSellers = (filters?: SellerFilters, pagination?: SellerPagination) => {
  const user = useStore((state) => state.user);

  return useQuery({
    queryKey: ['sellers', user?.organizationId, filters, pagination],
    queryFn: async () => {
      if (!user?.organizationId) throw new Error('Usuario no tiene organización asignada');
      const all = await fetchSellers(filters);
      const page = pagination?.page ?? 1;
      const limit = pagination?.limit ?? 200;
      return { sellers: all.slice((page - 1) * limit, page * limit), total: all.length };
    },
    enabled: !!user?.organizationId,
    staleTime: 3 * 60 * 1000,
    gcTime: 5 * 60 * 1000,
  });
};

export const useActiveSellers = (options?: { enabled?: boolean }) => {
  const user = useStore((state) => state.user);

  return useQuery({
    queryKey: ['sellers', 'active', user?.organizationId],
    queryFn: async () => {
      return fetchSellers({ isActive: true });
    },
    enabled: !!user?.organizationId && (options?.enabled ?? true),
    staleTime: 3 * 60 * 1000,
    gcTime: 5 * 60 * 1000,
  });
};

export const useMySeller = (options?: { enabled?: boolean }) => {
  const user = useStore((state) => state.user);

  return useQuery({
    queryKey: ['sellers', 'me', user?.organizationId, user?.id],
    queryFn: async () => {
      return call(api.GET('/api/v1/sellers/me'));
    },
    enabled: !!user?.organizationId && !!user?.id && (options?.enabled ?? true),
    staleTime: 3 * 60 * 1000,
    gcTime: 5 * 60 * 1000,
    retry: false,
  });
};

export const useCreateSeller = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: async (data: { name: string }) => {
      return call(api.POST('/api/v1/sellers', { body: data }));
    },
    onSuccess: () => {
      invalidateSellers(queryClient, user?.organizationId);
      toast.success('Vendedor creado exitosamente');
    },
    onError: (error) => {
      console.error('Error creando el vendedor:', error);
      toast.error(error instanceof Error ? error.message : 'Error al crear el vendedor');
    },
  });
};

export const useUpdateSeller = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: async ({ sellerId, sellerData }: UpdateSellerParams) => {
      return call(api.PATCH('/api/v1/sellers/{id}', { params: { path: { id: sellerId } }, body: sellerData }));
    },
    onSuccess: (data) => {
      invalidateSellers(queryClient, user?.organizationId);
      if (data?.isActive === false) toast.success('Vendedor desactivado exitosamente');
      else toast.success('Vendedor actualizado exitosamente');
    },
    onError: (error) => {
      console.error('Error actualizando el vendedor:', error);
      toast.error(error instanceof Error ? error.message : 'Error al actualizar el vendedor');
    },
  });
};

export const useDeleteSeller = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: async (sellerId: string) => {
      await call(api.DELETE('/api/v1/sellers/{id}', { params: { path: { id: sellerId } } }));
    },
    onSuccess: () => {
      invalidateSellers(queryClient, user?.organizationId);
      toast.success('Vendedor eliminado exitosamente');
    },
    onError: (error) => {
      console.error('Error eliminando el vendedor:', error);
      toast.error(error instanceof Error ? error.message : 'Error al eliminar el vendedor');
    },
  });
};
