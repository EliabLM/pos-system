import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  createSeller,
  deleteSeller,
  getActiveSellers,
  getMySeller,
  getSellers,
  updateSeller,
} from '@/actions/seller';
import { useStore } from '@/store';
import type { Seller } from '@/generated/prisma/browser';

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

/** Sellers of the organization with their status (owner only). */
export const useSellers = (filters?: SellerFilters, pagination?: SellerPagination) => {
  const user = useStore((state) => state.user);

  return useQuery({
    queryKey: ['sellers', user?.organizationId, filters, pagination],
    queryFn: async () => {
      if (!user?.organizationId) throw new Error('Usuario no tiene organización asignada');
      const response = await getSellers(filters, pagination);
      if (response.status !== 200) throw new Error(response.message);
      return response.data;
    },
    enabled: !!user?.organizationId,
    staleTime: 3 * 60 * 1000,
    gcTime: 5 * 60 * 1000,
  });
};

/** Active sellers for the sale selector (owner and admin). */
export const useActiveSellers = () => {
  const user = useStore((state) => state.user);

  return useQuery({
    queryKey: ['sellers', 'active', user?.organizationId],
    queryFn: async () => {
      const response = await getActiveSellers();
      if (response.status !== 200) throw new Error(response.message);
      return response.data;
    },
    enabled: !!user?.organizationId,
    staleTime: 3 * 60 * 1000,
    gcTime: 5 * 60 * 1000,
  });
};

/** Seller of the account registering the sale (quick sale default). */
export const useMySeller = () => {
  const user = useStore((state) => state.user);

  return useQuery({
    queryKey: ['sellers', 'me', user?.organizationId, user?.id],
    queryFn: async () => {
      const response = await getMySeller();
      if (response.status !== 200) throw new Error(response.message);
      return response.data;
    },
    enabled: !!user?.organizationId && !!user?.id,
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
      const response = await createSeller(data);
      if (response.status !== 201) throw new Error(response.message);
      return response.data;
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
      const response = await updateSeller(sellerId, sellerData);
      if (response.status !== 200) throw new Error(response.message);
      return response.data as Seller;
    },
    onSuccess: (data, variables) => {
      invalidateSellers(queryClient, user?.organizationId);
      queryClient.invalidateQueries({ queryKey: ['sellers', variables.sellerId] });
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
      const response = await deleteSeller(sellerId);
      if (response.status !== 200) throw new Error(response.message);
      return response;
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
