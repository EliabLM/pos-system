import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  updateUser,
  getUsers,
  getUserById,
  toggleUserStatus,
  softDeleteUser,
} from '@/actions/user';
import { useStore } from '@/store';
import { MembershipRole } from '@pos/core/prisma/browser';
import type { UpdateUserInput } from '@/actions/user/user.actions';

interface UserFilters {
  isActive?: boolean;
  role?: MembershipRole;
  storeId?: string;
  search?: string;
}

interface UserStatusToggleParams {
  userId: string;
  isActive: boolean;
}

export const useUsers = (
  filters?: UserFilters,
  includeDeleted: boolean = false
) => {
  const user = useStore((state) => state.user);

  return useQuery({
    queryKey: ['users', user?.organizationId, filters, includeDeleted],
    queryFn: async () => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada');
      }

      const response = await getUsers(filters, includeDeleted);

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

export const useUserById = (userId: string) => {
  return useQuery({
    queryKey: ['user', userId],
    queryFn: async () => {
      if (!userId) {
        throw new Error('ID de usuario requerido');
      }

      const response = await getUserById(userId);

      if (response.status !== 200) {
        throw new Error(response.message);
      }

      return response.data;
    },
    enabled: !!userId,
    staleTime: 3 * 60 * 1000,
    gcTime: 5 * 60 * 1000,
  });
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

      const response = await updateUser(userId, updateData);

      if (response.status !== 200) {
        throw new Error(response.message);
      }

      return response.data;
    },
    onSuccess: (data, variables) => {
      const updatedUser = data;

      queryClient.invalidateQueries({
        queryKey: ['users', user?.organizationId],
      });
      queryClient.invalidateQueries({
        queryKey: ['user', variables.userId],
      });

      if (updatedUser?.email) {
        queryClient.invalidateQueries({
          queryKey: ['user', 'email', updatedUser.email],
        });
      }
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

      const response = await toggleUserStatus(userId, isActive);

      if (response.status !== 200) {
        throw new Error(response.message);
      }

      return response.data;
    },
    onSuccess: (data, variables) => {
      queryClient.invalidateQueries({
        queryKey: ['users', user?.organizationId],
      });
      queryClient.invalidateQueries({
        queryKey: ['user', variables.userId],
      });
      queryClient.invalidateQueries({
        queryKey: ['users', 'role'],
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

      const response = await softDeleteUser(userId);

      if (response.status !== 200) {
        throw new Error(response.message);
      }

      return response;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({
        queryKey: ['users', user?.organizationId],
      });
      queryClient.invalidateQueries({
        queryKey: ['user', variables.userId],
      });
      queryClient.invalidateQueries({
        queryKey: ['users', 'role'],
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
