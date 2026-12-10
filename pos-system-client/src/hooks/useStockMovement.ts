import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createStockMovement,
  getStockMovements,
  getStockMovementById,
} from '@/actions/stock-movement';
import { useStore } from '@/store';
import { liveQuery } from '@/lib/refresh';
import { StockMovementType } from '@pos/core/prisma/browser';

// Tipos para los filtros y parámetros
interface StockMovementFilters {
  productId?: string;
  type?: StockMovementType;
  userId?: string;
  storeId?: string;
  dateFrom?: Date;
  dateTo?: Date;
  search?: string;
}

interface StockMovementPagination {
  page?: number;
  limit?: number;
}

interface CreateStockMovementData {
  productId: string;
  type: StockMovementType;
  quantity: number;
  reason?: string;
  reference?: string;
  storeId?: string;
}

// Hook principal para obtener movimientos de stock por organización
export const useStockMovements = (
  filters?: StockMovementFilters,
  pagination?: StockMovementPagination
) => {
  const user = useStore((state) => state.user);

  return useQuery({
    queryKey: ['stockMovements', user?.organizationId, filters, pagination],
    queryFn: async () => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada');
      }

      const response = await getStockMovements(filters, pagination);

      if (response.status !== 200) {
        throw new Error(response.message);
      }

      return response.data;
    },
    enabled: !!user?.organizationId,
    gcTime: 5 * 60 * 1000, // 5 minutos
    ...liveQuery('movements'),
  });
};

// Hook para obtener un movimiento de stock específico por ID
export const useStockMovementById = (movementId: string) => {
  return useQuery({
    queryKey: ['stockMovement', movementId],
    queryFn: async () => {
      if (!movementId) {
        throw new Error('ID de movimiento de stock requerido');
      }

      const response = await getStockMovementById(movementId);

      if (response.status !== 200) {
        throw new Error(response.message);
      }

      return response.data;
    },
    enabled: !!movementId,
    staleTime: 3 * 60 * 1000, // 3 minutos
    gcTime: 5 * 60 * 1000, // 5 minutos
  });
};

// Hook para crear movimiento de stock
export const useCreateStockMovement = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: async (stockMovementData: CreateStockMovementData) => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada');
      }

      const response = await createStockMovement(stockMovementData);

      if (response.status !== 201) {
        throw new Error(response.message);
      }

      return response.data;
    },
    onSuccess: (data) => {
      // Invalidar queries relacionadas con movimientos de stock
      queryClient.invalidateQueries({
        queryKey: ['stockMovements', user?.organizationId],
      });

      // Invalidar resumen de stock del producto específico
      if (data?.productId) {
        queryClient.invalidateQueries({
          queryKey: ['stockSummary', 'product', data.productId],
        });
        queryClient.invalidateQueries({
          queryKey: ['stockMovements', 'product', data.productId],
        });

        // Invalidar queries de productos para reflejar el nuevo stock
        queryClient.invalidateQueries({
          queryKey: ['products', user?.organizationId],
        });
        queryClient.invalidateQueries({
          queryKey: ['product', data.productId],
        });
        queryClient.invalidateQueries({
          queryKey: ['products', 'lowStock'],
        });
      }

      // Invalidar analíticas
      queryClient.invalidateQueries({
        queryKey: ['stockAnalytics'],
      });
    },
    onError: (error) => {
      console.error('Error creando el movimiento de stock:', error);
    },
  });
};

// Hooks de utilidad para operaciones específicas

// Hook para crear entrada de stock
export const useCreateStockIn = () => {
  const createMovement = useCreateStockMovement();

  return useMutation({
    mutationFn: async ({
      productId,
      quantity,
      reason,
      reference,
      storeId,
    }: {
      productId: string;
      quantity: number;
      reason?: string;
      reference?: string;
      storeId?: string;
    }) => {
      return createMovement.mutateAsync({
        productId,
        type: 'IN',
        quantity,
        reason,
        reference,
        storeId,
      });
    },
  });
};

// Hook para crear salida de stock
export const useCreateStockOut = () => {
  const createMovement = useCreateStockMovement();

  return useMutation({
    mutationFn: async ({
      productId,
      quantity,
      reason,
      reference,
      storeId,
    }: {
      productId: string;
      quantity: number;
      reason?: string;
      reference?: string;
      storeId?: string;
    }) => {
      return createMovement.mutateAsync({
        productId,
        type: 'OUT',
        quantity,
        reason,
        reference,
        storeId,
      });
    },
  });
};

// Hook para crear ajuste de stock
export const useCreateStockAdjustment = () => {
  const createMovement = useCreateStockMovement();

  return useMutation({
    mutationFn: async ({
      productId,
      quantity,
      reason,
      reference,
      storeId,
    }: {
      productId: string;
      quantity: number;
      reason?: string;
      reference?: string;
      storeId?: string;
    }) => {
      return createMovement.mutateAsync({
        productId,
        type: 'ADJUSTMENT',
        quantity,
        reason,
        reference,
        storeId,
      });
    },
  });
};
