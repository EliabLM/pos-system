import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useStore } from '@/store';
import { shown } from '@/hooks/reportRequest';
import { getProfitLossReport, getProfitabilityReport, getCashFlowReport } from '@/lib/api/report-requests';
import type { FinancialRangeFilters as FinancialReportFilters } from '@/lib/api/reports';

export function useProfitLossReport(
  filters: FinancialReportFilters,
  enabled = true
) {
  const organizationId = useStore((state) => state.user?.organizationId);

  return useQuery({
    queryKey: ['reports', 'financial', 'profit-loss', organizationId, filters],
    queryFn: async () => {
      return shown(() => getProfitLossReport(filters));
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
      return shown(() => getProfitabilityReport(filters));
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
      return shown(() => getCashFlowReport(filters));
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
