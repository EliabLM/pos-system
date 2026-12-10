import { unwrap } from '@pos/api-client';
import type { CreateSaleRequest } from '@pos/dto-types';
import { keepPreviousData, useQuery } from '@tanstack/react-query';

import { api, queryClient } from '@/features/session/app-session';
import { useIdempotentMutation } from '@/features/session/idempotent-mutation';

const RESULTS = 10;

/** Products that match a search, to add to the cart. Nothing while the search is empty. */
export const useProductSearch = (search: string) =>
  useQuery({
    queryKey: ['products', 'sell', search],
    queryFn: async () =>
      (await unwrap(api.GET('/api/v1/products', { params: { query: { limit: RESULTS, search } } }))).data,
    enabled: search.length > 0,
    placeholderData: keepPreviousData,
  });

/** Customers that match a search, to attach one to the sale. */
export const useCustomerSearch = (search: string) =>
  useQuery({
    queryKey: ['customers', 'sell', search],
    queryFn: async () =>
      (await unwrap(api.GET('/api/v1/customers', { params: { query: { limit: 5, search } } }))).data,
    enabled: search.length > 0,
    placeholderData: keepPreviousData,
  });

/** The active sellers: a sale is attributed to one of them. */
export const useSellers = () =>
  useQuery({
    queryKey: ['sellers'],
    queryFn: async () => (await unwrap(api.GET('/api/v1/sellers', { params: { query: { limit: 100 } } }))).data,
  });

/** The active payment methods a sale is paid with; «Crédito» is not one (a venta a crédito is its status). */
export const usePaymentMethods = () =>
  useQuery({
    queryKey: ['payment-methods'],
    queryFn: async () =>
      (await unwrap(api.GET('/api/v1/payment-methods', { params: { query: { limit: 100 } } }))).data.filter(
        (method) => method.type !== 'CREDIT',
      ),
  });

/** Creates a sale; whatever the API answered, the shift, the stock and the list of sales are read again. */
export const useCreateSale = () =>
  useIdempotentMutation(
    (body: CreateSaleRequest, key: string) =>
      unwrap(api.POST('/api/v1/sales', { params: { header: { 'Idempotency-Key': key } }, body })),
    {
      onSettled: () => {
        void queryClient.invalidateQueries({ queryKey: ['shift'] });
        void queryClient.invalidateQueries({ queryKey: ['products'] });
        void queryClient.invalidateQueries({ queryKey: ['sales'] });
      },
    },
  );
