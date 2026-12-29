import { unwrap } from '@pos/api-client';
import type { CreateSaleRequest } from '@pos/dto-types';
import { keepPreviousData, useQuery } from '@tanstack/react-query';

import { api, queryClient } from '@/features/session/app-session';
import { rereadSales } from '@/features/sales/use-sales';
import { useIdempotentMutation } from '@/features/session/idempotent-mutation';

const RESULTS = 10;

export const useProductSearch = (search: string) =>
  useQuery({
    queryKey: ['products', 'sell', search],
    queryFn: async () =>
      (await unwrap(api.GET('/api/v1/products', { params: { query: { limit: RESULTS, search, status: 'active' } } }))).data,
    enabled: search.length > 0,
    placeholderData: keepPreviousData,
  });

export const useCustomerSearch = (search: string) =>
  useQuery({
    queryKey: ['customers', 'sell', search],
    queryFn: async () =>
      (await unwrap(api.GET('/api/v1/customers', { params: { query: { limit: 5, search } } }))).data,
    enabled: search.length > 0,
    placeholderData: keepPreviousData,
  });

export const useSellers = () =>
  useQuery({
    queryKey: ['sellers'],
    queryFn: async () => (await unwrap(api.GET('/api/v1/sellers', { params: { query: { limit: 100 } } }))).data,
  });

export const usePaymentMethods = () =>
  useQuery({
    queryKey: ['payment-methods'],
    queryFn: async () =>
      (await unwrap(api.GET('/api/v1/payment-methods', { params: { query: { limit: 100 } } }))).data.filter(
        (method) => method.type !== 'CREDIT',
      ),
  });

export async function rereadAfterSale() {
  await rereadSales();
  void queryClient.invalidateQueries({ queryKey: ['shift'] });
  void queryClient.invalidateQueries({ queryKey: ['products'] });
  void queryClient.invalidateQueries({ queryKey: ['accounts-receivable'] });
}

export const useCreateSale = () =>
  useIdempotentMutation(
    (body: CreateSaleRequest, key: string) =>
      unwrap(api.POST('/api/v1/sales', { params: { header: { 'Idempotency-Key': key } }, body })),
    {
      onSettled: () => {
        void queryClient.invalidateQueries({ queryKey: ['shift'] });
        void queryClient.invalidateQueries({ queryKey: ['products'] });
        void queryClient.invalidateQueries({ queryKey: ['accounts-receivable'] });
        void queryClient.invalidateQueries({ queryKey: ['sales'] });
      },
    },
  );

export const useCreditWarning = (customerId: string | null, enabled: boolean) =>
  useQuery({
    queryKey: ['accounts-receivable', 'credit-warning', customerId],
    queryFn: () =>
      unwrap(api.GET('/api/v1/customers/{id}/credit-warning', { params: { path: { id: customerId ?? '' } } })),
    enabled: customerId !== null && enabled,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
