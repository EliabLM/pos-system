import { unwrap } from '@pos/api-client';
import type { CreateInvitationRequest } from '@pos/dto-types';
import { useMutation, useQuery } from '@tanstack/react-query';

import { api, queryClient, useKnownRole } from '@/features/session/app-session';

const INVITATIONS = ['invitations'];

export const useInvitations = () =>
  useQuery({
    queryKey: INVITATIONS,
    queryFn: async () => (await unwrap(api.GET('/api/v1/invitations'))).data,
    enabled: useKnownRole() === 'OWNER',
  });

const refreshInvitations = () => void queryClient.invalidateQueries({ queryKey: INVITATIONS });

export const useCreateInvitation = () =>
  useMutation({
    mutationFn: (body: CreateInvitationRequest) => unwrap(api.POST('/api/v1/invitations', { body })),
    onSettled: refreshInvitations,
  });

export const useRevokeInvitation = () =>
  useMutation({
    mutationFn: async (id: string) => {
      await unwrap(api.DELETE('/api/v1/invitations/{id}', { params: { path: { id } } }));
    },
    onSettled: refreshInvitations,
  });
