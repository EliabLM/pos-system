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

// Tipos para los filtros de purchases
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

// ===========================
// HOOKS PRINCIPALES
// ===========================

// Hook principal para obtener purchases por organización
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
    staleTime: 2 * 60 * 1000, // 2 minutos
    gcTime: 5 * 60 * 1000, // 5 minutos
  });
};

// Hook para obtener una purchase específica por ID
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
    staleTime: 3 * 60 * 1000, // 3 minutos
    gcTime: 5 * 60 * 1000, // 5 minutos
  });
};

// ===========================
// HOOKS DE MUTACIÓN
// ===========================

// Hook para crear purchase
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
      // Invalidar múltiples queries relacionadas
      queryClient.invalidateQueries({
        queryKey: ['purchases', user?.organizationId],
      });
      queryClient.invalidateQueries({
        queryKey: ['purchases', 'pending'],
      });
      queryClient.invalidateQueries({
        queryKey: ['purchases', 'analytics'],
      });

      // Si se creó con número de compra, invalidar búsqueda por número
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

// Hook para recibir purchase (CRÍTICO - actualiza stock)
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
      // Invalidar purchases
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

      // ¡CRÍTICO! Invalidar productos para reflejar nuevo stock
      queryClient.invalidateQueries({
        queryKey: ['products', user?.organizationId],
      });
      queryClient.invalidateQueries({
        queryKey: ['products', 'lowStock'],
      });

      // Invalidar stock movements
      queryClient.invalidateQueries({
        queryKey: ['stockMovements'],
      });

      // Si tiene número de compra, invalidar búsqueda por número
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

// Hook para cancelar purchase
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
      // Invalidar queries relacionadas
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

      // Si tiene número de compra, invalidar búsqueda por número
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
