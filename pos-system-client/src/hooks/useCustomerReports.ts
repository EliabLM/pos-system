import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useStore } from '@/store';
import { shown } from '@/hooks/reportRequest';
import {
  getCustomerSummary,
  getTopCustomers,
  getCustomerSegments,
  getCustomerRetention,
  getCohortAnalysis,
  getCustomerActivitySegments,
} from '@/lib/api/report-requests';
import {
  CustomerReportFilters,
} from '@/interfaces/reports';

export function useCustomerSummary(
  filters: CustomerReportFilters,
  enabled = true
) {
  const organizationId = useStore((state) => state.user?.organizationId);

  return useQuery({
    placeholderData: keepPreviousData,
    queryKey: ['reports', 'customers', 'summary', organizationId, filters],
    queryFn: async () => {
      return shown(() => getCustomerSummary(filters));
    },
    enabled: enabled && Boolean(
      organizationId &&
      filters.dateRange.startDate &&
      filters.dateRange.endDate
    ),
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
}

export function useTopCustomers(
  filters: CustomerReportFilters,
  enabled = true
) {
  const organizationId = useStore((state) => state.user?.organizationId);

  return useQuery({
    placeholderData: keepPreviousData,
    queryKey: ['reports', 'customers', 'top', organizationId, filters],
    queryFn: async () => {
      return shown(() => getTopCustomers(filters));
    },
    enabled: enabled && Boolean(
      organizationId &&
      filters.dateRange.startDate &&
      filters.dateRange.endDate
    ),
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
}

export function useCustomerSegments(
  filters: CustomerReportFilters,
  enabled = true
) {
  const organizationId = useStore((state) => state.user?.organizationId);

  return useQuery({
    placeholderData: keepPreviousData,
    queryKey: ['reports', 'customers', 'segments', organizationId, filters],
    queryFn: async () => {
      return shown(() => getCustomerSegments(filters));
    },
    enabled: enabled && Boolean(
      organizationId &&
      filters.dateRange.startDate &&
      filters.dateRange.endDate
    ),
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
}

export function useCustomerRetention(
  filters: CustomerReportFilters,
  enabled = true
) {
  const organizationId = useStore((state) => state.user?.organizationId);

  return useQuery({
    queryKey: ['reports', 'customers', 'retention', organizationId, filters],
    queryFn: async () => {
      return shown(() => getCustomerRetention(filters));
    },
    enabled: enabled && Boolean(
      organizationId &&
      filters.dateRange.startDate &&
      filters.dateRange.endDate
    ),
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
}

export function useCohortAnalysis(
  filters: CustomerReportFilters,
  enabled = true
) {
  const organizationId = useStore((state) => state.user?.organizationId);

  return useQuery({
    placeholderData: keepPreviousData,
    queryKey: ['reports', 'customers', 'cohort', organizationId, filters],
    queryFn: async () => {
      return shown(() => getCohortAnalysis(filters));
    },
    enabled: enabled && Boolean(
      organizationId &&
      filters.dateRange.startDate &&
      filters.dateRange.endDate
    ),
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
}

export function useCustomerActivitySegments(
  filters: CustomerReportFilters,
  enabled = true
) {
  const organizationId = useStore((state) => state.user?.organizationId);

  return useQuery({
    placeholderData: keepPreviousData,
    queryKey: ['reports', 'customers', 'activity-segments', organizationId, filters],
    queryFn: async () => {
      return shown(() => getCustomerActivitySegments(filters));
    },
    enabled: enabled && Boolean(
      organizationId &&
      filters.dateRange.startDate &&
      filters.dateRange.endDate
    ),
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
}
