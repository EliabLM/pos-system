import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createUnitMeasure,
  getUnitMeasures,
  type CreateUnitMeasureInput,
  type UpdateUnitMeasureInput,
  updateUnitMeasure,
  softDeleteUnitMeasure,
} from '@/actions/unit-measure';
import { useStore } from '@/store';

export const useUnitMeasures = (isActive?: boolean) => {
  const user = useStore((state) => state.user);

  return useQuery({
    queryKey: ['unit-measures', user?.organizationId, isActive],
    queryFn: async () => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada');
      }

      const response = await getUnitMeasures(isActive);

      if (response.status !== 200) {
        throw new Error(response.message);
      }

      return response.data;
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
      unitMeasureData: CreateUnitMeasureInput
    ) => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada');
      }

      const response = await createUnitMeasure(unitMeasureData);

      if (response.status !== 201) {
        throw new Error(response.message);
      }

      return response.data;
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
      unitMeasureData: UpdateUnitMeasureInput;
    }) => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada');
      }

      const response = await updateUnitMeasure(unitMeasureId, unitMeasureData);

      if (response.status !== 200) {
        throw new Error(response.message);
      }

      return response.data;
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

      const response = await softDeleteUnitMeasure(unitMeasureId);

      if (response.status !== 200) {
        throw new Error(response.message);
      }

      return response;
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
