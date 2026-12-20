import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { getAuditLogDetail, getAuditLogs, type AuditFiltersInput } from '@/actions/audit';
import { useStore } from '@/store';

const PAGE_SIZE = 30;

export const useAuditLogs = (filters: AuditFiltersInput) => {
  const user = useStore((state) => state.user);

  return useInfiniteQuery({
    queryKey: ['audit-logs', user?.organizationId, filters],
    queryFn: async ({ pageParam }) => {
      const response = await getAuditLogs({ filters, limit: PAGE_SIZE, ...(pageParam ? { cursor: pageParam } : {}) });
      if (response.status !== 200 || !response.data) throw new Error(response.message);
      return response.data;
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
    queryFn: async () => {
      const response = await getAuditLogDetail(id ?? '');
      if (response.status !== 200 || !response.data) throw new Error(response.message);
      return response.data;
    },
    enabled: !!user?.organizationId && !!id,
    staleTime: 60_000,
  });
};
