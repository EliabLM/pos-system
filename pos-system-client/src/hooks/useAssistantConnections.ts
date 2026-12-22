import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '@/lib/api/client';
import { callApi as call } from '@/lib/api/call';
import { toAssistantConnection } from '@/lib/api/assistant';
import { useIdempotentMutation } from '@/hooks/useIdempotentMutation';
import { useStore } from '@/store';

const ASSISTANT_CONNECTIONS = ['assistant-connections'] as const;

export const useAssistantConnections = () => {
  const userId = useStore((state) => state.user?.id);
  return useQuery({
    queryKey: [...ASSISTANT_CONNECTIONS, userId],
    queryFn: async () => (await call(api.GET('/api/v1/assistant-connections'))).data.map(toAssistantConnection),
    enabled: !!userId,
    staleTime: 0,
  });
};

export const useDisconnectAssistant = () => {
  const queryClient = useQueryClient();
  return useIdempotentMutation(
    async (id: string, key: string) => {
      await call(
        api.DELETE('/api/v1/assistant-connections/{id}', {
          params: { path: { id }, header: { 'Idempotency-Key': key } },
        }),
      );
      return 'Asistente desconectado';
    },
    {
      onSuccess: (message) => toast.success(message),
      onError: (error) => toast.error(error.message),
      onSettled: () => queryClient.invalidateQueries({ queryKey: ASSISTANT_CONNECTIONS }),
    },
  );
};
