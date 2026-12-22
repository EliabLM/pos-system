import { useQuery } from '@tanstack/react-query';
import { useStore } from '@/store';
import { liveQuery } from '@/lib/refresh';
import { shown } from '@/hooks/reportRequest';
import {
  getStockStatusReport,
  getStockMovementsReport,
  getInventoryValuationReport,
  getInventoryRotationReport,
} from '@/lib/api/report-requests';
import { InventoryReportFilters } from '@/interfaces/reports';

export function useStockStatusReport() {
  const organizationId = useStore((state) => state.user?.organizationId);

  return useQuery({
    queryKey: ['reports', 'inventory', 'stock-status', organizationId],
    queryFn: async () => {
      return shown(() => getStockStatusReport());
    },
    enabled: Boolean(organizationId),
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
      return shown(() => getStockMovementsReport(filters));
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

export function useInventoryValuationReport() {
  const organizationId = useStore((state) => state.user?.organizationId);

  return useQuery({
    queryKey: ['reports', 'inventory', 'valuation', organizationId],
    queryFn: async () => {
      return shown(() => getInventoryValuationReport());
    },
    enabled: Boolean(organizationId),
    staleTime: 0,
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
      return shown(() => getInventoryRotationReport(filters));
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
