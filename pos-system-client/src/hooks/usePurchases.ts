import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  createPurchase,
  getPurchases,
  getPurchaseById,
  receivePurchase,
  cancelPurchase,
} from '@/actions/purchase';
import { useStore } from '@/store';
import { Purchase, PurchaseItem, PurchaseStatus } from '@pos/core/prisma/browser';
import { Serialized } from '@/interfaces';

interface PurchaseFilters {
  supplierId?: string;
  status?: PurchaseStatus;
  dateFrom?: Date;
  dateTo?: Date;
  search?: string;
  minAmount?: number;
  maxAmount?: number;
}

interface PurchasePagination {
  page?: number;
  limit?: number;
}

interface CreatePurchaseParams {
  purchaseData: Omit<
    Serialized<Purchase>,
    | 'id'
    | 'organizationId'
    | 'purchaseNumber'
    | 'createdAt'
    | 'updatedAt'
    | 'isDeleted'
    | 'deletedAt'
  >;
  purchaseItems: Omit<
    Serialized<PurchaseItem>,
    | 'id'
    | 'organizationId'
    | 'purchaseId'
    | 'createdAt'
    | 'updatedAt'
    | 'isDeleted'
    | 'deletedAt'
  >[];
}

export const usePurchases = (
  filters?: PurchaseFilters,
  includeDeleted: boolean = false,
  pagination?: PurchasePagination
) => {
  const user = useStore((state) => state.user);

  return useQuery({
    queryKey: [
      'purchases',
      user?.organizationId,
      filters,
      includeDeleted,
      pagination,
    ],
    queryFn: async () => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada');
      }

      const response = await getPurchases(
        filters,
        includeDeleted,
        pagination
      );

      if (response.status !== 200) {
        throw new Error(response.message);
      }

      return response.data;
    },
    enabled: !!user?.organizationId,
    staleTime: 2 * 60 * 1000,
    gcTime: 5 * 60 * 1000,
  });
};

export const usePurchaseById = (purchaseId: string | null) => {
  return useQuery({
    queryKey: ['purchase', purchaseId],
    queryFn: async () => {
      if (!purchaseId) {
        return null;
      }

      const response = await getPurchaseById(purchaseId);

      if (response.status !== 200) {
        throw new Error(response.message);
      }

      return response.data;
    },
    enabled: !!purchaseId,
    staleTime: 3 * 60 * 1000,
    gcTime: 5 * 60 * 1000,
  });
};

export const useCreatePurchase = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: async ({ purchaseData, purchaseItems }: CreatePurchaseParams) => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada');
      }

      const response = await createPurchase(
        purchaseData,
        purchaseItems
      );

      if (response.status !== 201) {
        throw new Error(response.message);
      }

      return response.data;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({
        queryKey: ['purchases', user?.organizationId],
      });
      queryClient.invalidateQueries({
        queryKey: ['purchases', 'pending'],
      });
      queryClient.invalidateQueries({
        queryKey: ['purchases', 'analytics'],
      });

      if (data?.purchaseNumber) {
        queryClient.invalidateQueries({
          queryKey: ['purchase', 'number', user?.organizationId, data.purchaseNumber],
        });
      }

      toast.success('Compra creada exitosamente');
    },
    onError: (error) => {
      console.error('Error creando la compra:', error);
      toast.error(
        error instanceof Error
          ? error.message
          : 'Error al crear la compra'
      );
    },
  });
};

export const useReceivePurchase = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: async ({ purchaseId }: { purchaseId: string }) => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada');
      }

      const response = await receivePurchase(purchaseId);

      if (response.status !== 200) {
        throw new Error(response.message);
      }

      return response.data;
    },
    onSuccess: (data, variables) => {
      queryClient.invalidateQueries({
        queryKey: ['purchases', user?.organizationId],
      });
      queryClient.invalidateQueries({
        queryKey: ['purchase', variables.purchaseId],
      });
      queryClient.invalidateQueries({
        queryKey: ['purchases', 'pending'],
      });
      queryClient.invalidateQueries({
        queryKey: ['purchases', 'analytics'],
      });

      queryClient.invalidateQueries({
        queryKey: ['products', user?.organizationId],
      });
      queryClient.invalidateQueries({
        queryKey: ['products', 'lowStock'],
      });

      queryClient.invalidateQueries({
        queryKey: ['stockMovements'],
      });

      if (data?.purchaseNumber) {
        queryClient.invalidateQueries({
          queryKey: ['purchase', 'number', user?.organizationId, data.purchaseNumber],
        });
      }

      toast.success('Compra recibida exitosamente. Stock actualizado.');
    },
    onError: (error) => {
      console.error('Error recibiendo la compra:', error);
      toast.error(
        error instanceof Error
          ? error.message
          : 'Error al recibir la compra'
      );
    },
  });
};

export const useCancelPurchase = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: async ({ purchaseId, reason }: { purchaseId: string; reason?: string }) => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada');
      }

      const response = await cancelPurchase(purchaseId, reason);

      if (response.status !== 200) {
        throw new Error(response.message);
      }

      return response.data;
    },
    onSuccess: (data, variables) => {
      queryClient.invalidateQueries({
        queryKey: ['purchases', user?.organizationId],
      });
      queryClient.invalidateQueries({
        queryKey: ['purchase', variables.purchaseId],
      });
      queryClient.invalidateQueries({
        queryKey: ['purchases', 'pending'],
      });
      queryClient.invalidateQueries({
        queryKey: ['purchases', 'analytics'],
      });

      if (data?.purchaseNumber) {
        queryClient.invalidateQueries({
          queryKey: ['purchase', 'number', user?.organizationId, data.purchaseNumber],
        });
      }

      toast.success('Compra cancelada exitosamente');
    },
    onError: (error) => {
      console.error('Error cancelando la compra:', error);
      toast.error(
        error instanceof Error
          ? error.message
          : 'Error al cancelar la compra'
      );
    },
  });
};
