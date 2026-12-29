import { useQuery } from '@tanstack/react-query';
import { unwrap } from '@pos/api-client';
import { api } from '@/lib/api/client';
import { useStore } from '@/store';

export const useCreditWarning = (customerId: string | null, enabled: boolean) => {
  const organizationId = useStore((state) => state.user?.organizationId);
  return useQuery({
    queryKey: ['sales', organizationId, 'credit-warning', customerId],
    queryFn: () =>
      unwrap(api.GET('/api/v1/customers/{id}/credit-warning', { params: { path: { id: customerId ?? '' } } })),
    enabled: !!organizationId && !!customerId && enabled,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
};
