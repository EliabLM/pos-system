import type { ProductFilters } from '@/lib/api/catalog';

export function productSearchFilters(search: string, activeOnly: boolean): ProductFilters {
  return {
    search: search || undefined,
    ...(activeOnly ? { isActive: true } : {}),
  };
}
