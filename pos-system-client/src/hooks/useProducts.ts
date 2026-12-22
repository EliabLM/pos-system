import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api/client';
import {
  callCatalogApi as call,
  fetchAllPages,
  toCreateProductRequest,
  toProductQuery,
  toUpdateProductRequest,
  toWebProduct,
  type CreateProductInput,
  type ProductFilters,
  type UpdateProductInput,
  type WebProduct,
} from '@/lib/api/catalog';
import { useStore } from '@/store';
import { liveQuery } from '@/lib/refresh';

export type { CreateProductInput, ProductFilters, UpdateProductInput };

const byNewest = (a: WebProduct, b: WebProduct) => b.createdAt.getTime() - a.createdAt.getTime();

const RECENT_MOVEMENTS = 5;

interface ProductsRefresh {
  screen?: 'sale' | 'products';
  enabled?: boolean;
  keepPrevious?: boolean;
}

export const useProducts = (
  filters?: ProductFilters,
  includeDeleted: boolean = false,
  { screen = 'products', enabled = true, keepPrevious = false }: ProductsRefresh = {}
) => {
  const user = useStore((state) => state.user);

  return useQuery({
    queryKey: ['products', user?.organizationId, filters, includeDeleted],
    queryFn: async () => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada');
      }

      const products = (
        await fetchAllPages((cursor) =>
          call(api.GET('/api/v1/products', { params: { query: toProductQuery(filters, cursor) } })),
        )
      ).map(toWebProduct);

      return filters?.belowCost ? products : products.sort(byNewest);
    },
    enabled: enabled && !!user?.organizationId,
    gcTime: 10 * 60 * 1000,
    placeholderData: keepPrevious ? keepPreviousData : undefined,
    ...liveQuery(screen),
  });
};

export const useProductById = (productId: string, enabled: boolean = true) => {
  return useQuery({
    queryKey: ['product', productId],
    queryFn: async () => {
      if (!productId) {
        throw new Error('ID de producto requerido');
      }

      const [product, movements] = await Promise.all([
        call(api.GET('/api/v1/products/{id}', { params: { path: { id: productId } } })),
        call(api.GET('/api/v1/stock-movements', { params: { query: { productId, limit: RECENT_MOVEMENTS } } })),
      ]);

      return {
        ...toWebProduct(product),
        stockMovements: movements.data.map(({ createdAt, ...movement }) => ({
          ...movement,
          createdAt: new Date(createdAt),
        })),
      };
    },
    enabled: enabled && !!productId,
    gcTime: 5 * 60 * 1000,
    ...liveQuery('products'),
  });
};

export const useCreateProduct = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: async (productData: CreateProductInput) => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada');
      }

      return toWebProduct(
        await call(api.POST('/api/v1/products', { body: toCreateProductRequest(productData) })),
      );
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['products', user?.organizationId],
      });
    },
    onError: (error) => {
      console.error('Error creando el producto:', error);
    },
  });
};

export const useUpdateProduct = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: async ({
      productId,
      updateData,
    }: {
      productId: string;
      updateData: UpdateProductInput;
    }) => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada');
      }

      return toWebProduct(
        await call(
          api.PATCH('/api/v1/products/{id}', {
            params: { path: { id: productId } },
            body: toUpdateProductRequest(updateData),
          }),
        ),
      );
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({
        queryKey: ['products', user?.organizationId],
      });
      queryClient.invalidateQueries({
        queryKey: ['product', variables.productId],
      });
    },
    onError: (error) => {
      console.error('Error actualizando el producto:', error);
    },
  });
};

export const useSoftDeleteProduct = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: async ({ productId }: { productId: string }) => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada');
      }

      await call(api.DELETE('/api/v1/products/{id}', { params: { path: { id: productId } } }));
    },
    onError: (error) => {
      console.error('Error eliminando el producto:', error);
    },
    onSettled: (_, __, variables) => {
      queryClient.invalidateQueries({
        queryKey: ['products', user?.organizationId],
      });
      queryClient.invalidateQueries({
        queryKey: ['product', variables.productId],
      });
    },
  });
};

export const useActiveProducts = (
  filters?: Omit<ProductFilters, 'isActive'>,
  refresh?: ProductsRefresh
) => {
  return useProducts({ ...filters, isActive: true }, false, refresh);
};
