import { ApiClientError, unwrap } from '@pos/api-client';
import type { CreateCustomerRequest, CustomerDetail, UpdateCustomerRequest } from '@pos/dto-types';
import { useMutation } from '@tanstack/react-query';

import { api, queryClient } from '@/features/session/app-session';
import { useIdempotentMutation } from '@/features/session/idempotent-mutation';

const showSaved = (customer: CustomerDetail) => {
  queryClient.setQueryData(['customer', customer.id], customer);
};

export const rereadCustomers = () => queryClient.invalidateQueries({ queryKey: ['customers'] });

export const useCreateCustomer = () =>
  useIdempotentMutation(
    (body: CreateCustomerRequest, key) =>
      unwrap(api.POST('/api/v1/customers', { params: { header: { 'Idempotency-Key': key } }, body })),
    { onSuccess: showSaved, onSettled: () => void rereadCustomers() },
  );

export const useUpdateCustomer = (id: string) =>
  useMutation({
    mutationFn: (body: UpdateCustomerRequest) =>
      unwrap(api.PATCH('/api/v1/customers/{id}', { params: { path: { id } }, body })),
    onSuccess: showSaved,
    onSettled: () => void rereadCustomers(),
  });

export const useDeleteCustomer = (id: string) =>
  useMutation({
    mutationFn: async () => {
      try {
        await unwrap(api.DELETE('/api/v1/customers/{id}', { params: { path: { id } } }));
      } catch (error) {
        if (!(error instanceof ApiClientError && error.status === 404)) throw error;
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['customer', id], refetchType: 'none' });
      void rereadCustomers();
    },
  });
