import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { unwrap } from '@pos/api-client';
import { getPendingInvitations } from '@/actions/invitation';
import { api } from '@/lib/api/client';
import { useStore } from '@/store';

export const usePendingInvitations = () => {
  const user = useStore((state) => state.user);

  return useQuery({
    queryKey: ['invitations', user?.organizationId],
    queryFn: async () => {
      const response = await getPendingInvitations();
      if (response.status !== 200) throw new Error(response.message);
      return response.data ?? [];
    },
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
      unwrap(api.POST('/api/v1/invitations', { body: { email, storeId } })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['invitations'] }),
  });
};

export const useCancelInvitation = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (invitationId: string) => {
      await unwrap(api.DELETE('/api/v1/invitations/{id}', { params: { path: { id: invitationId } } }));
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['invitations'] }),
  });
};
