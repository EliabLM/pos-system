import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { unwrap } from '@pos/api-client';
import { api } from '@/lib/api/client';
import { callApi } from '@/lib/api/call';
import { useStore } from '@/store';

const NOTICE_PREFERENCES = ['notice-preferences'] as const;

export const useNoticePreferences = () => {
  const user = useStore((state) => state.user);
  return useQuery({
    queryKey: [...NOTICE_PREFERENCES, user?.organizationId, user?.id],
    queryFn: () => unwrap(api.GET('/api/v1/me/notice-preferences')),
    enabled: user?.role === 'OWNER',
    staleTime: 0,
  });
};

export const noticeSavedMessage = (enabled: boolean) =>
  enabled
    ? 'Encendiste el aviso por correo. Te llega desde la siguiente mañana que toque.'
    : 'Apagaste el aviso por correo. Puedes encenderlo cuando quieras.';

export const useSetDueNotice = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (dueNoticeEnabled: boolean) =>
      callApi(api.PATCH('/api/v1/me/notice-preferences', { body: { dueNoticeEnabled } })),
    onSuccess: (saved, enabled) => {
      queryClient.setQueriesData({ queryKey: NOTICE_PREFERENCES }, saved);
      toast.success(noticeSavedMessage(enabled));
    },
  });
};
