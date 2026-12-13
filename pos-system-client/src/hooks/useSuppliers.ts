import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createSupplier,
  getSuppliers,
  updateSupplier,
  softDeleteSupplier,
  toggleSupplierActiveStatus,
  getSupplierPurchaseHistory,
  getSupplierStatistics,
} from '@/actions/supplier';
import { useStore } from '@/store';
import { Supplier } from '@pos/core/prisma/browser';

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
  supplierData: Omit<
    Supplier,
    | 'id'
    | 'organizationId'
    | 'createdAt'
    | 'updatedAt'
    | 'isDeleted'
    | 'deletedAt'
  >;
}

interface UpdateSupplierParams {
  supplierId: string;
  updateData: Partial<
    Omit<
      Supplier,
      | 'id'
      | 'organizationId'
      | 'createdAt'
      | 'updatedAt'
      | 'isDeleted'
      | 'deletedAt'
    >
  >;
}

export const useSuppliers = (
  filters?: SupplierFilters,
  includeDeleted: boolean = false,
  pagination?: SupplierPagination
) => {
  const user = useStore((state) => state.user);

  return useQuery({
    queryKey: [
      'suppliers',
      user?.organizationId,
      filters,
      includeDeleted,
      pagination,
    ],
    queryFn: async () => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada');
      }

      const response = await getSuppliers(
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
    staleTime: 3 * 60 * 1000,
    gcTime: 5 * 60 * 1000,
  });
};

export const useCreateSupplier = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: async ({ supplierData }: CreateSupplierParams) => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada');
      }

      const response = await createSupplier(supplierData);

      if (response.status !== 201) {
        throw new Error(response.message);
      }

      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['suppliers', user?.organizationId],
      });
    },
  });
};

export const useUpdateSupplier = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: async ({ supplierId, updateData }: UpdateSupplierParams) => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada');
      }

      const response = await updateSupplier(supplierId, updateData);

      if (response.status !== 200) {
        throw new Error(response.message);
      }

      return response.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({
        queryKey: ['suppliers', user?.organizationId],
      });
      queryClient.invalidateQueries({
        queryKey: ['supplier', variables.supplierId],
      });
    },
  });
};

export const useSoftDeleteSupplier = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: async ({ supplierId }: { supplierId: string }) => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada');
      }

      const response = await softDeleteSupplier(supplierId);

      if (response.status !== 200) {
        throw new Error(response.message);
      }

      return response;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({
        queryKey: ['suppliers', user?.organizationId],
      });
      queryClient.invalidateQueries({
        queryKey: ['supplier', variables.supplierId],
      });
    },
  });
};

export const useToggleSupplierActiveStatus = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: async ({ supplierId }: { supplierId: string }) => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada');
      }

      const response = await toggleSupplierActiveStatus(supplierId);

      if (response.status !== 200) {
        throw new Error(response.message);
      }

      return response.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({
        queryKey: ['suppliers', user?.organizationId],
      });
      queryClient.invalidateQueries({
        queryKey: ['supplier', variables.supplierId],
      });
    },
  });
};

export const useSupplierPurchaseHistory = (
  supplierId: string,
  pagination?: SupplierPagination
) => {
  return useQuery({
    queryKey: ['supplier', supplierId, 'purchases', pagination],
    queryFn: async () => {
      if (!supplierId) {
        throw new Error('ID de supplier requerido');
      }

      const response = await getSupplierPurchaseHistory(supplierId, pagination);

      if (response.status !== 200) {
        throw new Error(response.message);
      }

      return response.data;
    },
    enabled: !!supplierId,
    staleTime: 2 * 60 * 1000,
    gcTime: 5 * 60 * 1000,
  });
};

export const useSupplierStatistics = (supplierId: string) => {
  return useQuery({
    queryKey: ['supplier', supplierId, 'statistics'],
    queryFn: async () => {
      if (!supplierId) {
        throw new Error('ID de supplier requerido');
      }

      const response = await getSupplierStatistics(supplierId);

      if (response.status !== 200) {
        throw new Error(response.message);
      }

      return response.data;
    },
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

export const useAllSuppliers = (
  filters?: SupplierFilters,
  pagination?: SupplierPagination
) => {
  return useSuppliers(filters, false, pagination);
};
