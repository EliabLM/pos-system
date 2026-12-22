import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { UpdateMemberRequest } from '@pos/dto-types';
import { api } from '@/lib/api/client';
import { callCatalogApi as call, CATALOG_PAGE_SIZE, fetchAllPages } from '@/lib/api/catalog';
import {
  newestFirst,
  toUserStatus,
  toWebUser,
  type UpdateUserInput,
  type UserFilters,
  type WebUser,
} from '@/lib/api/team';
import { useStore } from '@/store';

interface UserStatusToggleParams {
  userId: string;
  isActive: boolean;
}

type UserStatus = 'active' | 'inactive' | 'deleted' | undefined;

const fetchUsers = (filters: UserFilters | undefined, status: UserStatus): Promise<WebUser[]> =>
  fetchAllPages((cursor) =>
    call(
      api.GET('/api/v1/users', {
        params: {
          query: {
            status,
            role: filters?.role,
            storeId: filters?.storeId,
            search: filters?.search || undefined,
            cursor,
            limit: CATALOG_PAGE_SIZE,
          },
        },
      }),
    ),
  ).then((members) => members.map(toWebUser));

export const useUsers = (filters?: UserFilters, includeDeleted: boolean = false) => {
  const user = useStore((state) => state.user);

  return useQuery({
    placeholderData: keepPreviousData,
    queryKey: ['users', user?.organizationId, filters, includeDeleted],
    queryFn: async () => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada');
      }

      const status = toUserStatus(filters?.isActive);
      if (!includeDeleted) return newestFirst(await fetchUsers(filters, status));

      const [live, removed] = await Promise.all([fetchUsers(filters, status), fetchUsers(filters, 'deleted')]);
      return newestFirst([...live, ...removed]);
    },
    enabled: !!user?.organizationId,
    staleTime: 5 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
  });
};

export const useUserById = (userId: string) => {
  return useQuery({
    queryKey: ['user', userId],
    queryFn: async () => {
      if (!userId) {
        throw new Error('ID de usuario requerido');
      }

      return toWebUser(await call(api.GET('/api/v1/users/{id}', { params: { path: { id: userId } } })));
    },
    enabled: !!userId,
    staleTime: 3 * 60 * 1000,
    gcTime: 5 * 60 * 1000,
  });
};

const updateMember = async (userId: string, updateData: UpdateUserInput): Promise<WebUser> => {
  const { password, ...changes } = updateData;
  const path = { id: userId };
  const body: UpdateMemberRequest = changes;
  let member =
    Object.keys(changes).length > 0
      ? await call(api.PATCH('/api/v1/users/{id}', { params: { path }, body }))
      : await call(api.GET('/api/v1/users/{id}', { params: { path } }));
  if (password) {
    await call(api.POST('/api/v1/users/{id}/password', { params: { path }, body: { password } }));
    member = await call(api.GET('/api/v1/users/{id}', { params: { path } }));
  }
  return toWebUser(member);
};

export const useUpdateUser = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: async ({
      userId,
      updateData,
    }: {
      userId: string;
      updateData: UpdateUserInput;
    }) => {
      if (!user?.id) {
        throw new Error('Usuario no autenticado');
      }

      return updateMember(userId, updateData);
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({
        queryKey: ['users', user?.organizationId],
      });
      queryClient.invalidateQueries({
        queryKey: ['user', variables.userId],
      });
    },
    onError: (error) => {
      console.error('Error actualizando el usuario:', error);
    },
  });
};

export const useToggleUserStatus = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: async ({ userId, isActive }: UserStatusToggleParams) => {
      if (!user?.id) {
        throw new Error('Usuario no autenticado');
      }

      return toWebUser(
        await call(api.PATCH('/api/v1/users/{id}', { params: { path: { id: userId } }, body: { isActive } })),
      );
    },
    onSuccess: (data, variables) => {
      queryClient.invalidateQueries({
        queryKey: ['users', user?.organizationId],
      });
      queryClient.invalidateQueries({
        queryKey: ['user', variables.userId],
      });
    },
    onError: (error) => {
      console.error('Error cambiando el estado del usuario:', error);
    },
  });
};

export const useSoftDeleteUser = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: async ({ userId }: { userId: string }) => {
      if (!user?.id) {
        throw new Error('Usuario no autenticado');
      }

      await call(api.DELETE('/api/v1/users/{id}', { params: { path: { id: userId } } }));
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({
        queryKey: ['users', user?.organizationId],
      });
      queryClient.invalidateQueries({
        queryKey: ['user', variables.userId],
      });
    },
    onError: (error) => {
      console.error('Error eliminando el usuario:', error);
    },
  });
};

export const useActiveUsers = (filters?: Omit<UserFilters, 'isActive'>) => {
  return useUsers({ ...filters, isActive: true });
};
