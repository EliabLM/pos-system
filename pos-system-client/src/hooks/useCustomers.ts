import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { unwrap } from '@pos/api-client';
import type { CreateCustomerRequest, CustomerDetail, UpdateCustomerRequest } from '@pos/dto-types';
import { useIdempotentMutation } from '@/hooks/useIdempotentMutation';
import { api } from '@/lib/api/client';
import { ALL_PAGES_SIZE, collectPages, newestFirst } from '@/lib/api/pages';
import { useStore } from '@/store';

export type CustomerView = CustomerDetail;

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

type CustomerData = CreateCustomerRequest & { isActive?: boolean };

interface CreateCustomerParams {
  customerData: CustomerData;
}

interface UpdateCustomerParams {
  customerId: string;
  updateData: UpdateCustomerRequest;
}

const statusOf = (isActive: boolean | undefined): 'all' | 'active' | 'inactive' =>
  isActive === undefined ? 'all' : isActive ? 'active' : 'inactive';

export const useCustomers = (
  filters?: CustomerFilters,
  includeDeleted: boolean = false,
  pagination?: CustomerPagination,
  keepPrevious: boolean = false
) => {
  const user = useStore((state) => state.user);

  return useQuery({
    placeholderData: keepPrevious ? keepPreviousData : undefined,
    queryKey: ['customers', user?.organizationId, filters, includeDeleted, pagination],
    queryFn: async () => {
      const query = {
        ...(filters?.search ? { search: filters.search } : {}),
        status: statusOf(filters?.isActive),
        ...(filters?.city ? { city: filters.city } : {}),
        ...(filters?.department ? { department: filters.department } : {}),
      };
      const fetchPage = (cursor: string | undefined, limit: number) =>
        unwrap(api.GET('/api/v1/customers', { params: { query: { ...query, limit, ...(cursor ? { cursor } : {}) } } }));

      if (pagination?.limit) {
        const page = await fetchPage(undefined, pagination.limit);
        return { customers: page.data, total: page.data.length };
      }
      const customers = newestFirst(await collectPages((cursor) => fetchPage(cursor, ALL_PAGES_SIZE)));
      return { customers, total: customers.length };
    },
    enabled: !!user?.organizationId,
    staleTime: 3 * 60 * 1000,
    gcTime: 5 * 60 * 1000,
  });
};

export const useCreateCustomer = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useIdempotentMutation(
    async ({ customerData }: CreateCustomerParams, idempotencyKey) => {
      const { isActive, ...fields } = customerData;
      const created = await unwrap(
        api.POST('/api/v1/customers', { params: { header: { 'Idempotency-Key': idempotencyKey } }, body: fields }),
      );
      if (isActive !== false) return created;
      return unwrap(
        api.PATCH('/api/v1/customers/{id}', { params: { path: { id: created.id } }, body: { isActive: false } }),
      );
    },
    {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: ['customers', user?.organizationId] });
      },
    },
  );
};

export const useUpdateCustomer = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: ({ customerId, updateData }: UpdateCustomerParams) =>
      unwrap(api.PATCH('/api/v1/customers/{id}', { params: { path: { id: customerId } }, body: updateData })),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['customers', user?.organizationId] });
      queryClient.invalidateQueries({ queryKey: ['customer', variables.customerId] });
    },
  });
};

export const useSoftDeleteCustomer = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: ({ customerId }: { customerId: string }) =>
      unwrap(api.DELETE('/api/v1/customers/{id}', { params: { path: { id: customerId } } })),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['customers', user?.organizationId] });
      queryClient.invalidateQueries({ queryKey: ['customer', variables.customerId] });
    },
  });
};

export const useToggleCustomerActiveStatus = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: ({ customerId, isActive }: { customerId: string; isActive: boolean }) =>
      unwrap(
        api.PATCH('/api/v1/customers/{id}', { params: { path: { id: customerId } }, body: { isActive: !isActive } }),
      ),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['customers', user?.organizationId] });
      queryClient.invalidateQueries({ queryKey: ['customer', variables.customerId] });
    },
  });
};

export const useCustomerPurchaseHistory = (customerId: string, pagination?: CustomerPagination) => {
  return useQuery({
    queryKey: ['customer', customerId, 'purchases', pagination],
    queryFn: async () => {
      const page = await unwrap(
        api.GET('/api/v1/customers/{id}/purchases', {
          params: { path: { id: customerId }, query: { limit: pagination?.limit ?? 20 } },
        }),
      );
      return { sales: page.data, total: page.data.length };
    },
    enabled: !!customerId,
    staleTime: 2 * 60 * 1000,
    gcTime: 5 * 60 * 1000,
  });
};

export const useCustomerStatistics = (customerId: string) => {
  return useQuery({
    queryKey: ['customer', customerId, 'statistics'],
    queryFn: () => unwrap(api.GET('/api/v1/customers/{id}/statistics', { params: { path: { id: customerId } } })),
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

export const useAllCustomers = (filters?: CustomerFilters, pagination?: CustomerPagination) => {
  return useCustomers(filters, false, pagination, true);
};
