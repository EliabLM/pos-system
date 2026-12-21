import { ApiClientError } from '@pos/api-client';
import { useMutation, useQuery } from '@tanstack/react-query';

import { queryClient, useKnownRole } from '@/features/session/app-session';
import type { Catalog, CatalogItem, CatalogValues } from './catalog';

async function allItems(catalog: Catalog) {
  const items: CatalogItem[] = [];
  let cursor: string | null = null;
  do {
    const page: Awaited<ReturnType<Catalog['list']>> = await catalog.list(cursor);
    items.push(...page.data);
    cursor = page.pageInfo.nextCursor;
  } while (cursor);
  return items;
}

export const useCatalogItems = (catalog: Catalog) =>
  useQuery({
    queryKey: catalog.queryKey,
    queryFn: () => allItems(catalog),
    enabled: useKnownRole() === 'OWNER',
  });

const refresh = (catalog: Catalog) => () =>
  catalog.affects.forEach((queryKey) => void queryClient.invalidateQueries({ queryKey }));

export interface Draft {
  values: CatalogValues;
  isActive: boolean;
}

export const useCreateItem = (catalog: Catalog) =>
  useMutation({
    mutationFn: ({ values, isActive }: Draft) => catalog.create(values, isActive),
    onSettled: refresh(catalog),
  });

export const useUpdateItem = (catalog: Catalog, id: string) =>
  useMutation({
    mutationFn: ({ values, isActive }: Draft) => catalog.update(id, values, isActive),
    onSettled: refresh(catalog),
  });

export const useDeactivateItem = (catalog: Catalog, id: string) =>
  useMutation({ mutationFn: () => catalog.deactivate(id), onSettled: refresh(catalog) });

export const useDeleteItem = (catalog: Catalog, id: string) =>
  useMutation({
    mutationFn: async () => {
      try {
        await catalog.remove(id);
      } catch (error) {
        if (!(error instanceof ApiClientError && error.status === 404)) throw error;
      }
    },
    onSettled: refresh(catalog),
  });
