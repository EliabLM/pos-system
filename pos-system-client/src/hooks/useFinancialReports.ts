import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useStore } from '@/store';
import {
  getProfitLossReport,
  getProfitabilityReport,
  getCashFlowReport,
  FinancialReportFilters,
} from '@/actions/reports/financial-reports';

export function useProfitLossReport(
  filters: FinancialReportFilters,
  enabled = true
) {
  const organizationId = useStore((state) => state.user?.organizationId);

  return useQuery({
    queryKey: ['reports', 'financial', 'profit-loss', organizationId, filters],
    queryFn: async () => {
      const response = await getProfitLossReport(filters);

      if (response.status !== 200 || !response.data) {
        toast.error(response.message);
        throw new Error(response.message);
      }

      return response.data;
    },
    enabled: enabled && Boolean(
      organizationId &&
      filters.startDate &&
      filters.endDate
    ),
    staleTime: 10 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
}

export function useProfitabilityReport(
  filters: FinancialReportFilters,
  enabled = true
) {
  const organizationId = useStore((state) => state.user?.organizationId);

  return useQuery({
    placeholderData: keepPreviousData,
    queryKey: ['reports', 'financial', 'profitability', organizationId, filters],
    queryFn: async () => {
      const response = await getProfitabilityReport(filters);

      if (response.status !== 200 || !response.data) {
        toast.error(response.message);
        throw new Error(response.message);
      }

      return response.data;
    },
    enabled: enabled && Boolean(
      organizationId &&
      filters.startDate &&
      filters.endDate
    ),
    staleTime: 10 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
}

export function useCashFlowReport(
  filters: FinancialReportFilters,
  enabled = true
) {
  const organizationId = useStore((state) => state.user?.organizationId);

  return useQuery({
    queryKey: ['reports', 'financial', 'cash-flow', organizationId, filters],
    queryFn: async () => {
      const response = await getCashFlowReport(filters);

      if (response.status !== 200 || !response.data) {
        toast.error(response.message);
        throw new Error(response.message);
      }

      return response.data;
    },
    enabled: enabled && Boolean(
      organizationId &&
      filters.startDate &&
      filters.endDate
    ),
    staleTime: 10 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
}
