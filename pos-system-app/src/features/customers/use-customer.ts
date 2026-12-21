import { unwrap } from '@pos/api-client';
import { useQuery } from '@tanstack/react-query';

import { api } from '@/features/session/app-session';

export function useCustomer(id: string) {
  return useQuery({
    queryKey: ['customer', id],
    queryFn: () => unwrap(api.GET('/api/v1/customers/{id}', { params: { path: { id } } })),
  });
}

export function useCustomerBalance(id: string) {
  return useQuery({
    queryKey: ['customer', id, 'balance'],
    queryFn: () => unwrap(api.GET('/api/v1/customers/{id}/balance', { params: { path: { id } } })),
  });
}

export function useCustomerStatistics(id: string) {
  return useQuery({
    queryKey: ['customer', id, 'statistics'],
    queryFn: () => unwrap(api.GET('/api/v1/customers/{id}/statistics', { params: { path: { id } } })),
  });
}

export function useRecentPurchases(id: string) {
  return useQuery({
    queryKey: ['customer', id, 'purchases'],
    queryFn: () =>
      unwrap(api.GET('/api/v1/customers/{id}/purchases', { params: { path: { id }, query: { limit: 5 } } })),
  });
}
