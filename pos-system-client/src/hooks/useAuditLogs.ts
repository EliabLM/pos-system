import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { getAuditLogs } from '@/actions/audit';
import { useStore } from '@/store';

/** One page of the organization's audit trail (owner only, #27). */
export const useAuditLogs = (page: number, limit: number) => {
  const user = useStore((state) => state.user);

  return useQuery({
    queryKey: ['audit-logs', user?.organizationId, page, limit],
    queryFn: async () => {
      const response = await getAuditLogs({ page, limit });
      if (response.status !== 200 || !response.data) throw new Error(response.message);
      return response.data;
    },
    enabled: !!user?.organizationId,
    placeholderData: keepPreviousData,
    // Events are written by other screens: always refetch when this one opens.
    staleTime: 0,
  });
};
