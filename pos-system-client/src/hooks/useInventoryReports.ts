import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useStore } from '@/store';
import { liveQuery } from '@/lib/refresh';
import {
  getStockStatusReport,
  getStockMovementsReport,
  getInventoryValuationReport,
  getInventoryRotationReport,
} from '@/actions/reports';
import { InventoryReportFilters } from '@/interfaces/reports';

export function useStockStatusReport(
  filters: InventoryReportFilters,
  enabled = true
) {
  const organizationId = useStore((state) => state.user?.organizationId);

  return useQuery({
    queryKey: ['reports', 'inventory', 'stock-status', organizationId, filters],
    queryFn: async () => {
      const response = await getStockStatusReport(filters);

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
    ...liveQuery('inventory'),
  });
}

export function useStockMovementsReport(
  filters: InventoryReportFilters,
  enabled = true
) {
  const organizationId = useStore((state) => state.user?.organizationId);

  return useQuery({
    queryKey: ['reports', 'inventory', 'movements', organizationId, filters],
    queryFn: async () => {
      const response = await getStockMovementsReport(filters);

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

export function useInventoryValuationReport(
  filters: InventoryReportFilters,
  enabled = true
) {
  const organizationId = useStore((state) => state.user?.organizationId);

  return useQuery({
    queryKey: ['reports', 'inventory', 'valuation', organizationId, filters],
    queryFn: async () => {
      const response = await getInventoryValuationReport(filters);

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

export function useInventoryRotationReport(
  filters: InventoryReportFilters,
  enabled = true
) {
  const organizationId = useStore((state) => state.user?.organizationId);

  return useQuery({
    queryKey: ['reports', 'inventory', 'rotation', organizationId, filters],
    queryFn: async () => {
      const response = await getInventoryRotationReport(filters);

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
