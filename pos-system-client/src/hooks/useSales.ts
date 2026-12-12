import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createSale,
  getSales,
  getSaleById,
  updateSale,
  cancelSale,
} from '@/actions/sale';
import { useStore } from '@/store';
import { SaleStatus } from '@pos/core/prisma/browser';
import type { CreateSaleInput, UpdateSaleInput } from '@/actions/sale/sale.schemas';
import type { StockShortage } from '@/interfaces';

export class SaleStockError extends Error {
  constructor(
    message: string,
    readonly shortages: StockShortage[]
  ) {
    super(message);
  }
}

interface SaleFilters {
  storeId?: string;
  customerId?: string;
  userId?: string;
  status?: SaleStatus;
  dateFrom?: Date;
  dateTo?: Date;
  search?: string;
  minAmount?: number;
  maxAmount?: number;
}

type CreateSaleParams = CreateSaleInput;

interface UpdateSaleParams {
  saleId: string;
  updateData: UpdateSaleInput;
}

export const useSales = (filters?: SaleFilters, includeDeleted: boolean = false) => {
  const user = useStore((state) => state.user);

  return useInfiniteQuery({
    queryKey: ['sales', user?.organizationId, user?.role, user?.storeId, filters, includeDeleted],
    queryFn: async ({ pageParam }) => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada');
      }

      const response = await getSales(filters, includeDeleted, { cursor: pageParam });

      if (response.status !== 200 || !response.data) {
        throw new Error(response.message);
      }

      return response.data;
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    enabled: !!user?.organizationId && !!user?.id && !!user?.role,
    staleTime: 2 * 60 * 1000,
    gcTime: 5 * 60 * 1000,
  });
};

export const useSaleById = (saleId: string | null) => {
  return useQuery({
    queryKey: ['sale', saleId],
    queryFn: async () => {
      if (!saleId) {
        return null;
      }

      const response = await getSaleById(saleId);

      if (response.status !== 200) {
        throw new Error(response.message);
      }

      return response.data;
    },
    enabled: !!saleId,
    staleTime: 3 * 60 * 1000,
    gcTime: 5 * 60 * 1000,
  });
};

export const useCreateSale = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: async (sale: CreateSaleParams) => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada');
      }

      const response = await createSale(sale);

      if (response.stockShortages) {
        throw new SaleStockError(response.message, response.stockShortages);
      }
      if (response.status !== 201) {
        throw new Error(response.message);
      }

      return response.data;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({
        queryKey: ['sales', user?.organizationId],
      });
      queryClient.invalidateQueries({
        queryKey: ['sales', 'pending'],
      });
      queryClient.invalidateQueries({
        queryKey: ['sales', 'analytics'],
      });
      queryClient.invalidateQueries({
        queryKey: ['products', user?.organizationId],
      });
      queryClient.invalidateQueries({
        queryKey: ['products', 'lowStock'],
      });

      if (data?.saleNumber && data?.storeId) {
        queryClient.invalidateQueries({
          queryKey: ['sale', 'number', user?.organizationId, data.storeId, data.saleNumber],
        });
      }
    },
    onError: (error) => {
      console.error('Error creando la venta:', error);
      if (error instanceof SaleStockError) {
        return queryClient.invalidateQueries({ queryKey: ['products', user?.organizationId] });
      }
    },
  });
};

export const useUpdateSale = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: async ({ saleId, updateData }: UpdateSaleParams) => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada');
      }

      const response = await updateSale(saleId, updateData);

      if (response.status !== 200) {
        throw new Error(response.message);
      }

      return response.data;
    },
    onSuccess: (data, variables) => {
      queryClient.invalidateQueries({
        queryKey: ['sales', user?.organizationId],
      });
      queryClient.invalidateQueries({
        queryKey: ['sale', variables.saleId],
      });
      queryClient.invalidateQueries({
        queryKey: ['sales', 'pending'],
      });
      queryClient.invalidateQueries({
        queryKey: ['sales', 'overdue'],
      });
      queryClient.invalidateQueries({
        queryKey: ['sales', 'analytics'],
      });

      if (data?.saleNumber && data?.storeId) {
        queryClient.invalidateQueries({
          queryKey: ['sale', 'number', user?.organizationId, data.storeId, data.saleNumber],
        });
      }
    },
    onError: (error) => {
      console.error('Error actualizando la venta:', error);
    },
  });
};

export const useCancelSale = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: async ({ saleId, reason }: { saleId: string; reason?: string }) => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada');
      }

      const response = await cancelSale(saleId, reason);

      if (response.status !== 200) {
        throw new Error(response.message);
      }

      return response.data;
    },
    onSuccess: (data, variables) => {
      queryClient.invalidateQueries({
        queryKey: ['sales', user?.organizationId],
      });
      queryClient.invalidateQueries({
        queryKey: ['sale', variables.saleId],
      });
      queryClient.invalidateQueries({
        queryKey: ['sales', 'pending'],
      });
      queryClient.invalidateQueries({
        queryKey: ['sales', 'overdue'],
      });
      queryClient.invalidateQueries({
        queryKey: ['sales', 'analytics'],
      });
      queryClient.invalidateQueries({
        queryKey: ['products', user?.organizationId],
      });
      queryClient.invalidateQueries({
        queryKey: ['products', 'lowStock'],
      });

      if (data?.saleNumber && data?.storeId) {
        queryClient.invalidateQueries({
          queryKey: ['sale', 'number', user?.organizationId, data.storeId, data.saleNumber],
        });
      }
    },
    onError: (error) => {
      console.error('Error cancelando la venta:', error);
    },
  });
};
