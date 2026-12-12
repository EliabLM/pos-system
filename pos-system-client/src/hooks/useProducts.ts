import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createProduct,
  updateProduct,
  getProducts,
  getProductById,
  softDeleteProduct,
  type CreateProductInput,
  type UpdateProductInput,
} from '@/actions/product';
import { useStore } from '@/store';
import { liveQuery } from '@/lib/refresh';

interface ProductFilters {
  isActive?: boolean;
  categoryId?: string;
  brandId?: string;
  lowStock?: boolean;
  search?: string;
}

interface ProductsRefresh {
  screen?: 'sale' | 'products';
  enabled?: boolean;
}

export const useProducts = (
  filters?: ProductFilters,
  includeDeleted: boolean = false,
  { screen = 'products', enabled = true }: ProductsRefresh = {}
) => {
  const user = useStore((state) => state.user);

  return useQuery({
    queryKey: ['products', user?.organizationId, filters, includeDeleted],
    queryFn: async () => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada');
      }

      const response = await getProducts(filters, includeDeleted);

      if (response.status !== 200) {
        throw new Error(response.message);
      }

      return response.data;
    },
    enabled: enabled && !!user?.organizationId,
    gcTime: 10 * 60 * 1000,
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

      const response = await getProductById(productId);

      if (response.status !== 200) {
        throw new Error(response.message);
      }

      return response.data;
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

      const response = await createProduct(productData);

      if (response.status !== 201) {
        throw new Error(response.message);
      }

      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['products', user?.organizationId],
      });
      queryClient.invalidateQueries({
        queryKey: ['products', 'lowStock'],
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

      const response = await updateProduct(productId, updateData);

      if (response.status !== 200) {
        throw new Error(response.message);
      }

      return response.data;
    },
    onSuccess: (data, variables) => {
      const product = data;

      queryClient.invalidateQueries({
        queryKey: ['products', user?.organizationId],
      });
      queryClient.invalidateQueries({
        queryKey: ['product', variables.productId],
      });
      queryClient.invalidateQueries({
        queryKey: ['products', 'lowStock'],
      });

      if (product?.barcode) {
        queryClient.invalidateQueries({
          queryKey: ['product', 'barcode', product.barcode],
        });
      }
      if (product?.sku) {
        queryClient.invalidateQueries({
          queryKey: ['product', 'sku', product.sku],
        });
      }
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

      const response = await softDeleteProduct(productId);

      if (response.status !== 200) {
        throw new Error(response.message);
      }

      return response;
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
      queryClient.invalidateQueries({
        queryKey: ['products', 'lowStock'],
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
