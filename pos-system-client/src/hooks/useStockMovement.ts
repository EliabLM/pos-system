import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createStockMovement,
  deleteStockMovement,
  getStockMovements,
  getStockMovementById,
} from '@/actions/stock-movement';
import { toast } from 'sonner';
import { useStore } from '@/store';
import { liveQuery } from '@/lib/refresh';
import { StockMovementType } from '@pos/core/prisma/browser';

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

export const useStockMovements = (
  filters?: StockMovementFilters,
  pagination?: StockMovementPagination
) => {
  const user = useStore((state) => state.user);

  return useQuery({
    placeholderData: keepPreviousData,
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
    gcTime: 5 * 60 * 1000,
    ...liveQuery('movements'),
  });
};

export const useStockMovementById = (movementId: string, { enabled = true } = {}) => {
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
    enabled: enabled && !!movementId,
    staleTime: 0,
    gcTime: 5 * 60 * 1000,
  });
};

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
      queryClient.invalidateQueries({
        queryKey: ['stockMovements', user?.organizationId],
      });

      if (data?.productId) {
        queryClient.invalidateQueries({
          queryKey: ['products', user?.organizationId],
        });
        queryClient.invalidateQueries({
          queryKey: ['product', data.productId],
        });
      }
    },
    onError: (error) => {
      console.error('Error creando el movimiento de stock:', error);
    },
  });
};

export const useDeleteStockMovement = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: async (movementId: string) => {
      const response = await deleteStockMovement(movementId);

      if (response.status !== 200 || !response.data) {
        throw new Error(response.message);
      }

      return response.data;
    },
    onSuccess: (data) => {
      toast.success('Movimiento borrado');
      queryClient.invalidateQueries({ queryKey: ['stockMovements', user?.organizationId] });
      queryClient.invalidateQueries({ queryKey: ['products', user?.organizationId] });
      queryClient.invalidateQueries({ queryKey: ['product', data.productId] });
    },
    onError: (_error, movementId) => {
      queryClient.invalidateQueries({ queryKey: ['stockMovement', movementId] });
      queryClient.invalidateQueries({ queryKey: ['stockMovements', user?.organizationId] });
    },
  });
};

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
