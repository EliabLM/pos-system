import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api/client';
import { callApi as call } from '@/lib/api/call';
import { toAuditQuery, type AuditFiltersInput } from '@/lib/api/audit';
import { useStore } from '@/store';

export const useAuditLogs = (filters: AuditFiltersInput) => {
  const user = useStore((state) => state.user);

  return useInfiniteQuery({
    queryKey: ['audit-logs', user?.organizationId, filters],
    queryFn: async ({ pageParam }) => {
      const page = await call(
        api.GET('/api/v1/audit-logs', { params: { query: toAuditQuery(filters, pageParam || undefined) } }),
      );
      return { entries: page.data, nextCursor: page.pageInfo.nextCursor };
    },
    initialPageParam: '',
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: !!user?.organizationId,
    placeholderData: keepPreviousData,
    staleTime: 0,
  });
};

export const useAuditLog = (id: string | null) => {
  const user = useStore((state) => state.user);

  return useQuery({
    queryKey: ['audit-log', user?.organizationId, id],
    queryFn: () => call(api.GET('/api/v1/audit-logs/{id}', { params: { path: { id: id ?? '' } } })),
    enabled: !!user?.organizationId && !!id,
    staleTime: 60_000,
  });
};
