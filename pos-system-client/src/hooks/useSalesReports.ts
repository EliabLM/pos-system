import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useStore } from '@/store';
import {
  getSalesReport,
  getSalesByProduct,
  getSalesByCategory,
  getSalesByPayment,
  getSalesBySeller,
} from '@/actions/reports';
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
      const response = await getSalesReport(filters);

      if (response.status !== 200 || !response.data) {
        toast.error(response.message);
        throw new Error(response.message);
      }

      return response.data;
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
      const response = await getSalesByProduct(filters);

      if (response.status !== 200 || !response.data) {
        toast.error(response.message);
        throw new Error(response.message);
      }

      return response.data;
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
      const response = await getSalesByCategory(filters);

      if (response.status !== 200 || !response.data) {
        toast.error(response.message);
        throw new Error(response.message);
      }

      return response.data;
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
      const response = await getSalesByPayment(filters);

      if (response.status !== 200 || !response.data) {
        toast.error(response.message);
        throw new Error(response.message);
      }

      return response.data;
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
      const response = await getSalesBySeller(filters);

      if (response.status !== 200 || !response.data) {
        toast.error(response.message);
        throw new Error(response.message);
      }

      return response.data;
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
