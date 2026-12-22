import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { unwrap } from '@pos/api-client';
import type { StockMovement, StockMovementDetail } from '@pos/dto-types';
import { useIdempotentMutation } from '@/hooks/useIdempotentMutation';
import { api } from '@/lib/api/client';
import { useStore } from '@/store';
import { liveQuery } from '@/lib/refresh';
import { toBusinessDayKey } from '@/lib/time';

type StockMovementType = StockMovement['type'];

interface StockMovementFilters {
  productId?: string;
  type?: StockMovementType;
  userId?: string;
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

export interface StockMovementRow {
  id: string;
  type: StockMovementType;
  quantity: number;
  previousStock: number;
  newStock: number;
  reason: string | null;
  reference: string | null;
  storeId: string | null;
  createdAt: string;
  product: { id: string; name: string; sku: string | null; image: string | null };
  user: { id: string; name: string; email: string } | null;
}

export type StockMovementView = StockMovementRow & Pick<StockMovementDetail, 'source' | 'deletion'>;

const toRow = ({ product: { imageUrl, ...product }, ...movement }: StockMovement): StockMovementRow => ({
  ...movement,
  product: { ...product, image: imageUrl },
});

const WRITE_PATHS = {
  IN: '/api/v1/stock-movements/entries',
  OUT: '/api/v1/stock-movements/exits',
  ADJUSTMENT: '/api/v1/stock-movements/adjustments',
} as const;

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

      const page = await unwrap(
        api.GET('/api/v1/stock-movements', {
          params: {
            query: {
              productId: filters?.productId,
              type: filters?.type,
              userId: filters?.userId,
              search: filters?.search,
              from: filters?.dateFrom ? toBusinessDayKey(filters.dateFrom) : undefined,
              to: filters?.dateTo ? toBusinessDayKey(filters.dateTo) : undefined,
              page: pagination?.page ?? 1,
              limit: pagination?.limit ?? 50,
            },
          },
        }),
      );
      return { movements: page.data.map(toRow), total: page.summary.count };
    },
    enabled: !!user?.organizationId,
    gcTime: 5 * 60 * 1000,
    ...liveQuery('movements'),
  });
};

export const useStockMovementById = (movementId: string, { enabled = true } = {}) => {
  return useQuery({
    queryKey: ['stockMovement', movementId],
    queryFn: async (): Promise<StockMovementView> => {
      if (!movementId) {
        throw new Error('ID de movimiento de stock requerido');
      }

      const { source, deletion, ...movement } = await unwrap(
        api.GET('/api/v1/stock-movements/{id}', { params: { path: { id: movementId } } }),
      );
      return { ...toRow(movement), source, deletion };
    },
    enabled: enabled && !!movementId,
    staleTime: 0,
    gcTime: 5 * 60 * 1000,
  });
};

export const useCreateStockMovement = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useIdempotentMutation(
    async ({ type, productId, quantity, reason, reference, storeId }: CreateStockMovementData, idempotencyKey) => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada');
      }

      const recorded = await unwrap(
        api.POST(WRITE_PATHS[type], {
          params: { header: { 'Idempotency-Key': idempotencyKey } },
          body: { items: [{ productId, quantity }], reason, reference, storeId },
        }),
      );
      const [movement] = recorded.movements;
      if (!movement) throw new Error('No se registró el movimiento');
      return { ...toRow(movement), productId: movement.product.id };
    },
    {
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
    },
  );
};

export const useDeleteStockMovement = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: (movementId: string) =>
      unwrap(api.DELETE('/api/v1/stock-movements/{id}', { params: { path: { id: movementId } } })),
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
