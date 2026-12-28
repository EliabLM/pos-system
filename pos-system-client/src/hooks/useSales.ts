import { keepPreviousData, useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useIdempotentMutation } from '@/hooks/useIdempotentMutation';
import { api } from '@/lib/api/client';
import {
  SaleStockError,
  toCreateSaleRequest,
  toSaleListQuery,
  callSalesApi as call,
  type SaleListFilters,
} from '@/lib/api/sales';
import { useStore } from '@/store';
import type { CreateSaleInput } from '@/lib/schemas/sale.schemas';

export { SaleStockError };

export const useSales = (filters?: SaleListFilters) => {
  const user = useStore((state) => state.user);

  return useInfiniteQuery({
    placeholderData: keepPreviousData,
    queryKey: ['sales', user?.organizationId, user?.role, user?.storeId, filters],
    queryFn: async ({ pageParam }: { pageParam: string | undefined }) => {
      const page = await call(
        api.GET('/api/v1/sales', { params: { query: toSaleListQuery(filters, pageParam) } }),
      );
      return { sales: page.data, nextCursor: page.pageInfo.nextCursor, overdue: page.overdue };
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage: { nextCursor: string | null }) => lastPage.nextCursor ?? undefined,
    enabled: !!user?.organizationId && !!user?.id && !!user?.role,
    staleTime: 2 * 60 * 1000,
    gcTime: 5 * 60 * 1000,
  });
};

export const useSaleById = (saleId: string | null) => {
  return useQuery({
    queryKey: ['sale', saleId],
    queryFn: async () => {
      if (!saleId) return null;
      return call(api.GET('/api/v1/sales/{id}', { params: { path: { id: saleId } } }));
    },
    enabled: !!saleId,
    staleTime: 3 * 60 * 1000,
    gcTime: 5 * 60 * 1000,
  });
};

export const useCreateSale = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useIdempotentMutation(
    (sale: CreateSaleInput, key: string) =>
      call(
        api.POST('/api/v1/sales', {
          params: { header: { 'Idempotency-Key': key } },
          body: toCreateSaleRequest(sale),
        }),
      ),
    {
      keyOf: toCreateSaleRequest,
      onSuccess: async () => {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['sales', user?.organizationId] }),
          queryClient.invalidateQueries({ queryKey: ['products', user?.organizationId] }),
        ]);
      },
      onError: async (error) => {
        if (error instanceof SaleStockError) {
          await queryClient.invalidateQueries({ queryKey: ['products', user?.organizationId] });
        }
      },
    },
  );
};

export const useCancelSale = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useIdempotentMutation(
    ({ saleId, reason }: { saleId: string; reason: string }, key: string) =>
      call(
        api.POST('/api/v1/sales/{id}/cancel', {
          params: { path: { id: saleId }, header: { 'Idempotency-Key': key } },
          body: { reason },
        }),
      ),
    {
      onSuccess: async (_data, variables) => {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['sales', user?.organizationId] }),
          queryClient.invalidateQueries({ queryKey: ['sale', variables.saleId] }),
          queryClient.invalidateQueries({ queryKey: ['products', user?.organizationId] }),
        ]);
      },
    },
  );
};
