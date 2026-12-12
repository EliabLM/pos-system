import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createCustomer,
  getCustomers,
  updateCustomer,
  softDeleteCustomer,
  toggleCustomerActiveStatus,
  getCustomerPurchaseHistory,
  getCustomerStatistics,
} from '@/actions/customer';
import { useStore } from '@/store';
import { Customer } from '@pos/core/prisma/browser';

interface CustomerFilters {
  search?: string;
  isActive?: boolean;
  city?: string;
  department?: string;
}

interface CustomerPagination {
  page?: number;
  limit?: number;
}

interface CreateCustomerParams {
  customerData: Omit<
    Customer,
    | 'id'
    | 'organizationId'
    | 'createdAt'
    | 'updatedAt'
    | 'isDeleted'
    | 'deletedAt'
  >;
}

interface UpdateCustomerParams {
  customerId: string;
  updateData: Partial<
    Omit<
      Customer,
      | 'id'
      | 'organizationId'
      | 'createdAt'
      | 'updatedAt'
      | 'isDeleted'
      | 'deletedAt'
    >
  >;
}

export const useCustomers = (
  filters?: CustomerFilters,
  includeDeleted: boolean = false,
  pagination?: CustomerPagination
) => {
  const user = useStore((state) => state.user);

  return useQuery({
    queryKey: [
      'customers',
      user?.organizationId,
      filters,
      includeDeleted,
      pagination,
    ],
    queryFn: async () => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada');
      }

      const response = await getCustomers(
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

export const useCreateCustomer = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: async ({ customerData }: CreateCustomerParams) => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada');
      }

      const response = await createCustomer(customerData);

      if (response.status !== 201) {
        throw new Error(response.message);
      }

      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['customers', user?.organizationId],
      });
    },
    onError: (error) => {
      console.error('Error creando el customer:', error);
    },
  });
};

export const useUpdateCustomer = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: async ({ customerId, updateData }: UpdateCustomerParams) => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada');
      }

      const response = await updateCustomer(customerId, updateData);

      if (response.status !== 200) {
        throw new Error(response.message);
      }

      return response.data;
    },
    onSuccess: (data, variables) => {
      queryClient.invalidateQueries({
        queryKey: ['customers', user?.organizationId],
      });
      queryClient.invalidateQueries({
        queryKey: ['customer', variables.customerId],
      });

      if (data?.email) {
        queryClient.invalidateQueries({
          queryKey: ['customer', 'email', user?.organizationId, data.email],
        });
      }

      if (data?.document) {
        queryClient.invalidateQueries({
          queryKey: ['customer', 'document', user?.organizationId, data.document],
        });
      }
    },
    onError: (error) => {
      console.error('Error actualizando el customer:', error);
    },
  });
};

export const useSoftDeleteCustomer = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: async ({ customerId }: { customerId: string }) => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada');
      }

      const response = await softDeleteCustomer(customerId);

      if (response.status !== 200) {
        throw new Error(response.message);
      }

      return response
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({
        queryKey: ['customers', user?.organizationId],
      });
      queryClient.invalidateQueries({
        queryKey: ['customer', variables.customerId],
      });
    },
    onError: (error) => {
      console.error('Error eliminando el customer:', error);
    },
  });
};

export const useToggleCustomerActiveStatus = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: async ({ customerId }: { customerId: string }) => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada');
      }

      const response = await toggleCustomerActiveStatus(customerId);

      if (response.status !== 200) {
        throw new Error(response.message);
      }

      return response.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({
        queryKey: ['customers', user?.organizationId],
      });
      queryClient.invalidateQueries({
        queryKey: ['customer', variables.customerId],
      });
    },
    onError: (error) => {
      console.error('Error cambiando estado del customer:', error);
    },
  });
};

export const useCustomerPurchaseHistory = (
  customerId: string,
  pagination?: CustomerPagination
) => {
  return useQuery({
    queryKey: ['customer', customerId, 'purchases', pagination],
    queryFn: async () => {
      if (!customerId) {
        throw new Error('ID de cliente requerido');
      }

      const response = await getCustomerPurchaseHistory(customerId, pagination);

      if (response.status !== 200) {
        throw new Error(response.message);
      }

      return response.data;
    },
    enabled: !!customerId,
    staleTime: 2 * 60 * 1000,
    gcTime: 5 * 60 * 1000,
  });
};

export const useCustomerStatistics = (customerId: string) => {
  return useQuery({
    queryKey: ['customer', customerId, 'statistics'],
    queryFn: async () => {
      if (!customerId) {
        throw new Error('ID de cliente requerido');
      }

      const response = await getCustomerStatistics(customerId);

      if (response.status !== 200) {
        throw new Error(response.message);
      }

      return response.data;
    },
    enabled: !!customerId,
    staleTime: 5 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
  });
};

export const useActiveCustomers = (
  filters?: Omit<CustomerFilters, 'isActive'>,
  pagination?: CustomerPagination
) => {
  return useCustomers({ ...filters, isActive: true }, false, pagination);
};

export const useAllCustomers = (
  filters?: CustomerFilters,
  pagination?: CustomerPagination
) => {
  return useCustomers(filters, false, pagination);
};
