import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useStore } from '@/store';
import { shown } from '@/hooks/reportRequest';
import {
  getSalesReport,
  getSalesByProduct,
  getSalesByCategory,
  getSalesByPayment,
  getSalesBySeller,
} from '@/lib/api/report-requests';
import {
  SalesReportFilters,
} from '@/interfaces/reports';

export function useSalesReport(
  filters: SalesReportFilters,
  enabled = true
) {
  const organizationId = useStore((state) => state.user?.organizationId);

  return useQuery({
    queryKey: ['reports', 'sales', 'detailed', organizationId, filters],
    queryFn: async () => {
      return shown(() => getSalesReport(filters));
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

export function useSalesByProduct(
  filters: SalesReportFilters,
  enabled = true
) {
  const organizationId = useStore((state) => state.user?.organizationId);

  return useQuery({
    placeholderData: keepPreviousData,
    queryKey: ['reports', 'sales', 'by-product', organizationId, filters],
    queryFn: async () => {
      return shown(() => getSalesByProduct(filters));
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

export function useSalesByCategory(
  filters: SalesReportFilters,
  enabled = true
) {
  const organizationId = useStore((state) => state.user?.organizationId);

  return useQuery({
    placeholderData: keepPreviousData,
    queryKey: ['reports', 'sales', 'by-category', organizationId, filters],
    queryFn: async () => {
      return shown(() => getSalesByCategory(filters));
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

export function useSalesByPayment(
  filters: SalesReportFilters,
  enabled = true
) {
  const organizationId = useStore((state) => state.user?.organizationId);

  return useQuery({
    placeholderData: keepPreviousData,
    queryKey: ['reports', 'sales', 'by-payment', organizationId, filters],
    queryFn: async () => {
      return shown(() => getSalesByPayment(filters));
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

export function useSalesBySeller(
  filters: SalesReportFilters,
  enabled = true
) {
  const organizationId = useStore((state) => state.user?.organizationId);

  return useQuery({
    placeholderData: keepPreviousData,
    queryKey: ['reports', 'sales', 'by-seller', organizationId, filters],
    queryFn: async () => {
      return shown(() => getSalesBySeller(filters));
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
