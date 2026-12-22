import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api/client';
import { callApi as call } from '@/lib/api/call';
import { useStore } from '@/store';

export function useBusinessType(options?: { enabled?: boolean }) {
  const user = useStore((state) => state.user);
  const organizationId = user?.organizationId ?? '';

  return useQuery({
    queryKey: ['business-type', organizationId],
    queryFn: async () => {
      const config = await call(api.GET('/api/v1/business-config'));
      return config.businessType;
    },
    enabled: !!organizationId && (options?.enabled ?? true),
    staleTime: 1000 * 60 * 5,
  });
}
