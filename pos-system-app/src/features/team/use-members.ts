import { ApiClientError, unwrap } from '@pos/api-client';
import type { Member, UpdateMemberRequest } from '@pos/dto-types';
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query';

import { api, queryClient } from '@/features/session/app-session';
import { isOutcomeUnknown } from '@/features/session/idempotent-mutation';

export const PAGE_SIZE = 20;

export type MemberStatusFilter = 'active' | 'inactive' | 'all';

const listKey = ['members', 'list'];
const memberKey = (id: string) => ['members', 'one', id];

export function useMembers(status: MemberStatusFilter) {
  return useInfiniteQuery({
    queryKey: [...listKey, status],
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET('/api/v1/users', {
          params: {
            query: { limit: PAGE_SIZE, ...(status === 'all' ? {} : { status }), ...(pageParam ? { cursor: pageParam } : {}) },
          },
        }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.pageInfo.nextCursor,
    placeholderData: keepPreviousData,
  });
}

export const useMember = (id: string) =>
  useQuery({
    queryKey: memberKey(id),
    queryFn: () => unwrap(api.GET('/api/v1/users/{id}', { params: { path: { id } } })),
  });

export const useAssignableStores = () =>
  useQuery({
    queryKey: ['members', 'stores'],
    queryFn: async () =>
      (await unwrap(api.GET('/api/v1/stores', { params: { query: { status: 'active', limit: 100 } } }))).data,
  });

export class PartialSaveError extends Error {}

export interface MemberSave {
  password: string;
  changes: UpdateMemberRequest;
}

async function saveMember(id: string, { password, changes }: MemberSave) {
  const params = { path: { id } };
  if (password) await unwrap(api.POST('/api/v1/users/{id}/password', { params, body: { password } }));
  if (Object.keys(changes).length === 0) return;
  try {
    await unwrap(api.PATCH('/api/v1/users/{id}', { params, body: changes }));
  } catch (error) {
    if (!password) throw error;
    throw new PartialSaveError(
      error instanceof Error && !isOutcomeUnknown(error)
        ? `La contraseña se cambió, pero no se guardó lo demás: ${error.message}`
        : 'La contraseña se cambió, pero no sabemos si se guardó lo demás. Revisa los datos e inténtalo de nuevo',
    );
  }
}

const refreshMembers = () => {
  void queryClient.invalidateQueries({ queryKey: ['me'] });
  void queryClient.invalidateQueries({ queryKey: listKey });
};

export const useSaveMember = (member: Member) =>
  useMutation({
    mutationFn: (save: MemberSave) => saveMember(member.id, save),
    onSettled: () => {
      refreshMembers();
      void queryClient.invalidateQueries({ queryKey: memberKey(member.id) });
    },
  });

export const useRemoveMember = (id: string) =>
  useMutation({
    mutationFn: async () => {
      try {
        await unwrap(api.DELETE('/api/v1/users/{id}', { params: { path: { id } } }));
      } catch (error) {
        if (!(error instanceof ApiClientError && error.status === 404)) throw error;
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: memberKey(id), refetchType: 'none' });
      refreshMembers();
    },
  });
