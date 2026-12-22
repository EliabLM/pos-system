import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { UnitMeasureRequest, UpdateUnitMeasureRequest } from '@pos/dto-types'
import { api } from '@/lib/api/client'
import { CATALOG_PAGE_SIZE, callCatalogApi as call, fetchAllPages, toStatusQuery } from '@/lib/api/catalog'
import { useStore } from '@/store';

export const useUnitMeasures = (isActive?: boolean) => {
  const user = useStore((state) => state.user);

  return useQuery({
    queryKey: ['unit-measures', user?.organizationId, isActive],
    queryFn: async () => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada');
      }

      return fetchAllPages((cursor) =>
        call(api.GET('/api/v1/unit-measures', { params: { query: { status: toStatusQuery(isActive), cursor, limit: CATALOG_PAGE_SIZE } } })),
      )
    },
    enabled: !!user?.organizationId,
    staleTime: 5 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
  });
};

export const useCreateUnitMeasure = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: async (
      unitMeasureData: UnitMeasureRequest
    ) => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada');
      }

      return call(api.POST('/api/v1/unit-measures', { body: unitMeasureData }))
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['unit-measures', user?.organizationId],
      });
    },
    onError: (error) => {
      console.error('Error creando unidad de medida:', error);
    },
  });
};

export const useUpdateUnitMeasure = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: async ({
      unitMeasureId,
      unitMeasureData,
    }: {
      unitMeasureId: string;
      unitMeasureData: UpdateUnitMeasureRequest;
    }) => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada');
      }

      return call(
        api.PATCH('/api/v1/unit-measures/{id}', { params: { path: { id: unitMeasureId } }, body: unitMeasureData }),
      )
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['unit-measures', user?.organizationId],
      });
    },
    onError: (error) => {
      console.error('Error actualizando unidad de medida:', error);
    },
  });
};

export const useSoftDeleteUnitMeasure = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: async ({ unitMeasureId }: { unitMeasureId: string }) => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada');
      }

      await call(api.DELETE('/api/v1/unit-measures/{id}', { params: { path: { id: unitMeasureId } } }))
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['unit-measures', user?.organizationId],
      });
    },
    onError: (error) => {
      console.error('Error eliminando unidad de medida:', error);
    },
  });
};

export const useActiveUnitMeasures = () => {
  return useUnitMeasures(true);
};

export const useAllUnitMeasures = () => {
  return useUnitMeasures();
};
