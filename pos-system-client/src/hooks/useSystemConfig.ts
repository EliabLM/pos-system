import { useQuery } from '@tanstack/react-query';
import { getBusinessType } from '@/actions/system-config';
import { useStore } from '@/store';

// Hook específico para obtener tipo de negocio (SOLO LECTURA)
export function useBusinessType() {
  const user = useStore((state) => state.user);
  const organizationId = user?.organizationId ?? '';

  return useQuery({
    queryKey: ['business-type', organizationId],
    queryFn: async () => {
      const response = await getBusinessType();
      if (response.status !== 200) throw new Error(response.message);
      return response.data;
    },
    enabled: !!organizationId,
    staleTime: 1000 * 60 * 5, // Cache por 5 minutos
  });
}
