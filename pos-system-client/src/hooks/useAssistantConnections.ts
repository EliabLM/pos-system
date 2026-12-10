import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { disconnectAssistantConnection, getAssistantConnections } from '@/actions/assistant';
import { useStore } from '@/store';

const ASSISTANT_CONNECTIONS = ['assistant-connections'] as const;

/** The assistants the signed-in person connected (#336). */
export const useAssistantConnections = () => {
  const userId = useStore((state) => state.user?.id);
  return useQuery({
    queryKey: [...ASSISTANT_CONNECTIONS, userId],
    queryFn: async () => {
      const response = await getAssistantConnections();
      if (response.status !== 200) throw new Error(response.message);
      return response.data ?? [];
    },
    enabled: !!userId,
    // An assistant connects from outside: look again every time it is opened.
    staleTime: 0,
  });
};

export const useDisconnectAssistant = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const response = await disconnectAssistantConnection(id);
      if (response.status !== 200) throw new Error(response.message);
      return response;
    },
    onSuccess: (response) => toast.success(response.message),
    onError: (error) => toast.error(error.message),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ASSISTANT_CONNECTIONS }),
  });
};
