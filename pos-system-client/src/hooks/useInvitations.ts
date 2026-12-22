import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { callCatalogApi as call } from '@/lib/api/catalog';
import { api } from '@/lib/api/client';
import { useStore } from '@/store';

export const usePendingInvitations = () => {
  const user = useStore((state) => state.user);

  return useQuery({
    queryKey: ['invitations', user?.organizationId],
    queryFn: async () => (await call(api.GET('/api/v1/invitations'))).data,
    enabled: !!user?.organizationId && user.role === 'OWNER',
  });
};

export interface CreateInvitationInput {
  email: string;
  storeId: string;
}

export const useCreateInvitation = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ email, storeId }: CreateInvitationInput) =>
      call(api.POST('/api/v1/invitations', { body: { email, storeId } })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['invitations'] }),
  });
};

export const useCancelInvitation = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (invitationId: string) => {
      await call(api.DELETE('/api/v1/invitations/{id}', { params: { path: { id: invitationId } } }));
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['invitations'] }),
  });
};
