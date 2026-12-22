import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { unwrap } from '@pos/api-client';
import type { CreateSupplierRequest, Supplier, UpdateSupplierRequest } from '@pos/dto-types';
import { api } from '@/lib/api/client';
import { ALL_PAGES_SIZE, collectPages, newestFirst } from '@/lib/api/pages';
import { useStore } from '@/store';

export type SupplierView = Supplier;

interface SupplierFilters {
  search?: string;
  isActive?: boolean;
  city?: string;
  department?: string;
}

interface SupplierPagination {
  page?: number;
  limit?: number;
}

interface CreateSupplierParams {
  supplierData: CreateSupplierRequest;
}

interface UpdateSupplierParams {
  supplierId: string;
  updateData: UpdateSupplierRequest;
}

const statusOf = (isActive: boolean | undefined): 'all' | 'active' | 'inactive' =>
  isActive === undefined ? 'all' : isActive ? 'active' : 'inactive';

export const useSuppliers = (
  filters?: SupplierFilters,
  includeDeleted: boolean = false,
  pagination?: SupplierPagination
) => {
  const user = useStore((state) => state.user);

  return useQuery({
    queryKey: ['suppliers', user?.organizationId, filters, includeDeleted, pagination],
    queryFn: async () => {
      const query = {
        ...(filters?.search ? { search: filters.search } : {}),
        status: statusOf(filters?.isActive),
        ...(filters?.city ? { city: filters.city } : {}),
        ...(filters?.department ? { department: filters.department } : {}),
      };
      const fetchPage = (cursor: string | undefined, limit: number) =>
        unwrap(api.GET('/api/v1/suppliers', { params: { query: { ...query, limit, ...(cursor ? { cursor } : {}) } } }));

      if (pagination?.limit) {
        const page = await fetchPage(undefined, pagination.limit);
        return { suppliers: page.data, total: page.data.length };
      }
      const suppliers = newestFirst(await collectPages((cursor) => fetchPage(cursor, ALL_PAGES_SIZE)));
      return { suppliers, total: suppliers.length };
    },
    enabled: !!user?.organizationId,
    staleTime: 3 * 60 * 1000,
    gcTime: 5 * 60 * 1000,
  });
};

export const useCreateSupplier = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: ({ supplierData }: CreateSupplierParams) =>
      unwrap(api.POST('/api/v1/suppliers', { body: supplierData })),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['suppliers', user?.organizationId] });
    },
  });
};

export const useUpdateSupplier = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: ({ supplierId, updateData }: UpdateSupplierParams) =>
      unwrap(api.PATCH('/api/v1/suppliers/{id}', { params: { path: { id: supplierId } }, body: updateData })),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['suppliers', user?.organizationId] });
      queryClient.invalidateQueries({ queryKey: ['supplier', variables.supplierId] });
    },
  });
};

export const useSoftDeleteSupplier = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: ({ supplierId }: { supplierId: string }) =>
      unwrap(api.DELETE('/api/v1/suppliers/{id}', { params: { path: { id: supplierId } } })),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['suppliers', user?.organizationId] });
      queryClient.invalidateQueries({ queryKey: ['supplier', variables.supplierId] });
    },
  });
};

export const useToggleSupplierActiveStatus = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: ({ supplierId, isActive }: { supplierId: string; isActive: boolean }) =>
      unwrap(
        api.PATCH('/api/v1/suppliers/{id}', { params: { path: { id: supplierId } }, body: { isActive: !isActive } }),
      ),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['suppliers', user?.organizationId] });
      queryClient.invalidateQueries({ queryKey: ['supplier', variables.supplierId] });
    },
  });
};

export const useSupplierPurchaseHistory = (supplierId: string, pagination?: SupplierPagination) => {
  return useQuery({
    queryKey: ['supplier', supplierId, 'purchases', pagination],
    queryFn: async () => {
      const page = await unwrap(
        api.GET('/api/v1/suppliers/{id}/purchases', {
          params: { path: { id: supplierId }, query: { limit: pagination?.limit ?? 20 } },
        }),
      );
      return { purchases: page.data, total: page.data.length };
    },
    enabled: !!supplierId,
    staleTime: 2 * 60 * 1000,
    gcTime: 5 * 60 * 1000,
  });
};

export const useSupplierStatistics = (supplierId: string) => {
  return useQuery({
    queryKey: ['supplier', supplierId, 'statistics'],
    queryFn: () => unwrap(api.GET('/api/v1/suppliers/{id}/statistics', { params: { path: { id: supplierId } } })),
    enabled: !!supplierId,
    staleTime: 5 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
  });
};

export const useActiveSuppliers = (
  filters?: Omit<SupplierFilters, 'isActive'>,
  pagination?: SupplierPagination
) => {
  return useSuppliers({ ...filters, isActive: true }, false, pagination);
};

export const useAllSuppliers = (filters?: SupplierFilters, pagination?: SupplierPagination) => {
  return useSuppliers(filters, false, pagination);
};
