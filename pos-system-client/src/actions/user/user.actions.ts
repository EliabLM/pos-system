'use server';

import {
  MembershipRole,
  MembershipStatus,
  Organization,
  Prisma,
  Store,
  User,
} from '@pos/core/prisma/client';
import { violatedConstraint } from '@pos/core/violated-constraint';
import { ActionResponse } from '@/interfaces';
import { revokeAssistantConnections } from '@pos/core/assistant-connections';
import { audit } from '@pos/core/audit';
import { findAssignableStore, STORE_NOT_AVAILABLE_MESSAGE } from '@/lib/assignable-store';
import { actorErrorResponse, requireActor, type Actor } from '@/lib/auth/actor';
import { systemDb } from '@pos/core/db';
import { prisma } from '../utils';
import { syncOwnSellerName } from '@pos/core/own-seller';
import { restoreMember, softDeleteMember } from './membership-lifecycle';
import bcrypt from 'bcrypt';
import {
  idSchema,
  roleSchema,
  updateUserInputSchema,
  userFiltersSchema,
} from './user.schemas';

// ============================================================
// D3.3: users es identidad global; la tenancy (org, store, role) vive en
// memberships. Estas actions exponen la vista compuesta que consume la UI.
//
// Autorización (#11): todo sale de requireActor(). Solo el propietario gestiona
// usuarios y solo los de SU organización; no hay acciones multi-organización.
// Los administradores entran solo por invitación (#20, src/actions/invitation).
// ============================================================

export type UserWithTenancy = User & {
  role: MembershipRole | null;
  organizationId: string | null;
  storeId: string | null;
  organization: Organization | null;
  store: Store | null;
};

export interface UpdateUserInput {
  name?: string;
  email?: string;
  image?: string | null;
  isActive?: boolean;
  password?: string;
  role?: MembershipRole;
  storeId?: string | null;
}

export interface UserFilters {
  isActive?: boolean;
  role?: MembershipRole;
  storeId?: string;
  search?: string;
}

const OWNER_ONLY = { roles: [MembershipRole.OWNER] } as const;

/** Membresía de la organización del actor (la que se muestra en la vista). */
const orgMembershipInclude = (organizationId: string, includeDeleted = false) => ({
  where: {
    organizationId,
    ...(includeDeleted ? {} : { deletedAt: null, status: MembershipStatus.ACTIVE }),
  },
  orderBy: { createdAt: 'asc' as const },
  take: 1,
  include: {
    organization: true,
    defaultStore: true,
  },
});

type UserWithMemberships = User & {
  memberships: Array<{
    role: MembershipRole;
    organizationId: string;
    defaultStoreId: string | null;
    organization: Organization;
    defaultStore: Store | null;
  }>;
};

const composeUser = (user: UserWithMemberships): UserWithTenancy => {
  const membership = user.memberships[0] ?? null;
  // Sin destructuring-rest: se omite memberships (interno)
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    image: user.image,
    emailVerified: user.emailVerified,
    isActive: user.isActive,
    isDeleted: user.isDeleted,
    deletedAt: user.deletedAt,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
    lastLoginAt: user.lastLoginAt,
    passwordChangedAt: user.passwordChangedAt,
    role: membership?.role ?? null,
    organizationId: membership?.organizationId ?? null,
    storeId: membership?.defaultStoreId ?? null,
    organization: membership?.organization ?? null,
    store: membership?.defaultStore ?? null,
  };
};

const badRequest = (message: string) => ({ status: 400, message, data: null });
const SELLER_LINKED_MESSAGE =
  'No se puede eliminar permanentemente el usuario porque tiene un vendedor ligado. Usa la eliminación suave.';
const notFound = () => ({ status: 404, message: 'Usuario no encontrado', data: null });
const firstIssue = (error: { issues: Array<{ message: string }> }) =>
  error.issues[0]?.message ?? 'Datos inválidos';

/**
 * Usuario que pertenece a la organización del actor. Un usuario de otra
 * organización se trata como inexistente (404).
 */
const findOrgUser = (
  userId: string,
  organizationId: string,
  options: { includeDeleted?: boolean } = {}
) =>
  prisma.user.findFirst({
    where: {
      id: userId,
      ...(options.includeDeleted ? {} : { isDeleted: false }),
      memberships: {
        some: {
          organizationId,
          ...(options.includeDeleted ? {} : { deletedAt: null }),
        },
      },
    },
    include: { memberships: orgMembershipInclude(organizationId, options.includeDeleted) },
  });

/**
 * La identidad (email, contraseña, estado, borrado) es global: el propietario de una
 * organización no puede cambiarla si el usuario también pertenece a otra.
 */
const belongsToAnotherOrg = async (userId: string, organizationId: string) =>
  (await systemDb.membership.count({
    where: { userId, organizationId: { not: organizationId }, deletedAt: null },
  })) > 0;

/** Whatever the membership status, deleted included: that owner is still an owner. */
const isOrgOwner = async (userId: string, organizationId: string) =>
  (await prisma.membership.findFirst({
    where: { userId, organizationId, role: MembershipRole.OWNER },
    select: { id: true },
  })) !== null;

/** #193: an owner does not change the role of, deactivate or remove another one. */
const otherOwnerResponse = () => ({
  status: 403,
  message: 'No puedes cambiar el rol, desactivar ni eliminar a otro propietario',
  data: null,
});

const sharedIdentityResponse = () => ({
  status: 409,
  message: 'El usuario pertenece también a otra organización y no se puede modificar desde aquí',
  data: null,
});

/**
 * Audit row of a role change (#27). Call it before writing the new role. Reads
 * the membership whatever its status: a suspended member's role also changes.
 */
const auditRoleChange = async (
  tx: Prisma.TransactionClient,
  actor: Actor,
  userId: string,
  role: MembershipRole
) => {
  const membership = await tx.membership.findFirst({
    where: { userId, organizationId: actor.organizationId, deletedAt: null },
    select: { role: true },
  });
  if (!membership || membership.role === role) return;
  await audit(tx, actor, 'user.role_changed', {
    targetType: 'user',
    targetId: userId,
    oldValues: { role: membership.role },
    newValues: { role },
  });
};

// GET MANY — usuarios de la organización del actor (vía memberships)
export const getUsers = async (
  filters?: UserFilters,
  includeDeleted: boolean = false
): Promise<ActionResponse<UserWithTenancy[] | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);

    const parsed = userFiltersSchema.safeParse(filters);
    if (!parsed.success) return badRequest(firstIssue(parsed.error));
    const f = parsed.data;

    const membershipFilter: Prisma.MembershipWhereInput = {
      organizationId: actor.organizationId,
      ...(includeDeleted ? {} : { deletedAt: null, status: MembershipStatus.ACTIVE }),
      ...(f?.role ? { role: f.role } : {}),
      ...(f?.storeId ? { defaultStoreId: f.storeId } : {}),
    };

    const whereClause: Prisma.UserWhereInput = {
      isDeleted: includeDeleted ? undefined : false,
      memberships: { some: membershipFilter },
    };

    if (f?.isActive !== undefined) {
      whereClause.isActive = f.isActive;
    }

    if (f?.search) {
      whereClause.OR = [
        { name: { contains: f.search, mode: 'insensitive' } },
        { email: { contains: f.search, mode: 'insensitive' } },
      ];
    }

    const users = await prisma.user.findMany({
      where: whereClause,
      include: { memberships: orgMembershipInclude(actor.organizationId, includeDeleted) },
      orderBy: { createdAt: 'desc' },
    });

    return {
      status: 200,
      message: 'Usuarios obtenidos exitosamente',
      data: users.map(composeUser),
    };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    console.error('Error fetching users:', error);
    return { status: 500, message: 'Error interno del servidor', data: null };
  }
};

// GET ONE — el propietario ve usuarios de su organización; el administrador solo a sí mismo
export const getUserById = async (
  userId: string
): Promise<ActionResponse<UserWithTenancy | null>> => {
  try {
    const actor = await requireActor();

    if (!idSchema.safeParse(userId).success) {
      return badRequest('ID del usuario es requerido');
    }

    if (actor.role !== MembershipRole.OWNER && userId !== actor.userId) {
      return notFound();
    }

    const user = await findOrgUser(userId, actor.organizationId);
    if (!user) return notFound();

    return {
      status: 200,
      message: 'Usuario obtenido exitosamente',
      data: composeUser(user),
    };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    console.error('Error fetching user:', error);
    return { status: 500, message: 'Error interno del servidor', data: null };
  }
};

// UPDATE — campos de identidad en users; role/store en el membership de la org
export const updateUser = async (
  userId: string,
  updateData: UpdateUserInput
): Promise<ActionResponse<UserWithTenancy | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);

    if (!idSchema.safeParse(userId).success) {
      return badRequest('ID del usuario es requerido');
    }

    const parsed = updateUserInputSchema.safeParse(updateData);
    if (!parsed.success) return badRequest(firstIssue(parsed.error));
    const data = parsed.data;

    const existingUser = await findOrgUser(userId, actor.organizationId);
    if (!existingUser) return notFound();

    const isSelf = userId === actor.userId;
    if (isSelf && data.role !== undefined && data.role !== MembershipRole.OWNER) {
      return badRequest('No puedes quitarte el rol de propietario');
    }
    if (isSelf && data.isActive === false) {
      return badRequest('No puedes desactivar tu propio usuario');
    }

    // The e-mail is what the other owner signs in with: changing it deactivates them.
    const restrictsOtherOwner =
      !isSelf &&
      ((data.role !== undefined && data.role !== MembershipRole.OWNER) ||
        data.isActive === false ||
        (data.email !== undefined && data.email !== existingUser.email));
    if (restrictsOtherOwner && (await isOrgOwner(userId, actor.organizationId))) {
      return otherOwnerResponse();
    }

    // #183: changing a password closes that user's sessions, so between owners it
    // would be a way to take over the other account.
    if (data.password !== undefined && (await isOrgOwner(userId, actor.organizationId))) {
      return {
        status: 403,
        message: 'La contraseña de un propietario no se puede cambiar desde Usuarios',
        data: null,
      };
    }

    const changesIdentity =
      data.email !== undefined ||
      data.password !== undefined ||
      data.isActive !== undefined;
    if (changesIdentity && (await belongsToAnotherOrg(userId, actor.organizationId))) {
      return sharedIdentityResponse();
    }

    const membership = existingUser.memberships[0] ?? null;

    // Verificar unicidad de email si se está actualizando
    if (data.email && data.email !== existingUser.email) {
      const duplicateUserByEmail = await prisma.user.findFirst({
        where: {
          email: data.email,
          isDeleted: false,
          id: { not: userId },
        },
        select: { id: true },
      });

      if (duplicateUserByEmail) {
        return {
          status: 409,
          message: 'Ya existe un usuario con ese email',
          data: null,
        };
      }
    }

    // Verificar tienda si se está actualizando. Varios administradores pueden
    // compartir la misma tienda (#89): no hay regla de uno por tienda.
    if (data.storeId && data.storeId !== membership?.defaultStoreId) {
      if (!(await findAssignableStore(prisma, data.storeId, actor.organizationId))) {
        return badRequest(STORE_NOT_AVAILABLE_MESSAGE);
      }
    }

    const updatedUser = await prisma.$transaction(async (tx) => {
      const userChanges: Prisma.UserUpdateInput = {
        updatedAt: new Date(),
      };
      if (data.name !== undefined) userChanges.name = data.name;
      if (data.email !== undefined) userChanges.email = data.email;
      if (data.image !== undefined) userChanges.image = data.image;
      if (data.isActive !== undefined) userChanges.isActive = data.isActive;
      if (data.password) {
        // #69: Better Auth reads the password from the credential account.
        const password = await bcrypt.hash(data.password, 12);
        await tx.account.upsert({
          where: { providerId_accountId: { providerId: 'credential', accountId: userId } },
          create: { userId, providerId: 'credential', accountId: userId, password },
          update: { password },
        });
        userChanges.passwordChangedAt = new Date();

        // #176: whoever was signed in with the old password is out at once.
        const { count } = await tx.session.deleteMany({ where: { userId } });
        // Never the password nor its hash.
        await audit(tx, actor, 'user.password_changed', {
          targetType: 'user',
          targetId: userId,
          newValues: { closedSessions: count },
        });
      }

      await tx.user.update({ where: { id: userId }, data: userChanges });

      // #75: the account-linked seller follows the user's name.
      if (data.name !== undefined) {
        await syncOwnSellerName(tx, {
          organizationId: actor.organizationId,
          userId,
          name: data.name,
        });
      }

      if (data.role !== undefined) {
        await auditRoleChange(tx, actor, userId, data.role);
      }

      if (data.role !== undefined || data.storeId !== undefined) {
        await tx.membership.updateMany({
          where: {
            userId,
            organizationId: actor.organizationId,
            deletedAt: null,
          },
          data: {
            ...(data.role !== undefined ? { role: data.role } : {}),
            ...(data.storeId !== undefined ? { defaultStoreId: data.storeId } : {}),
          },
        });
      }

      return tx.user.findUniqueOrThrow({
        where: { id: userId },
        include: { memberships: orgMembershipInclude(actor.organizationId) },
      });
    });

    return {
      status: 200,
      message: 'Usuario actualizado exitosamente',
      data: composeUser(updatedUser),
    };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;

    console.error('Error updating user:', error);

    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2002') {
        return {
          status: 409,
          message: 'Ya existe un usuario con ese email',
          data: null,
        };
      }
      if (error.code === 'P2025') return notFound();
      if (error.code === 'P2003') {
        return badRequest('Una de las referencias especificadas no existe');
      }
    }

    return { status: 500, message: 'Error interno del servidor', data: null };
  }
};

// UPDATE USER ROLE — sobre el membership de la organización del actor
export const updateUserRole = async (
  userId: string,
  newRole: MembershipRole
): Promise<ActionResponse<UserWithTenancy | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);

    if (!idSchema.safeParse(userId).success) {
      return badRequest('ID del usuario es requerido');
    }
    const role = roleSchema.safeParse(newRole);
    if (!role.success) return badRequest('Rol inválido');

    if (userId === actor.userId) {
      return badRequest('No puedes cambiar tu propio rol');
    }

    const existingUser = await findOrgUser(userId, actor.organizationId);
    if (!existingUser) return notFound();

    if (role.data !== MembershipRole.OWNER && (await isOrgOwner(userId, actor.organizationId))) {
      return otherOwnerResponse();
    }

    await prisma.$transaction(async (tx) => {
      await auditRoleChange(tx, actor, userId, role.data);
      await tx.membership.updateMany({
        where: {
          userId,
          organizationId: actor.organizationId,
          deletedAt: null,
        },
        data: { role: role.data },
      });
    });

    const updatedUser = await prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: { memberships: orgMembershipInclude(actor.organizationId) },
    });

    return {
      status: 200,
      message: 'Rol de usuario actualizado exitosamente',
      data: composeUser(updatedUser),
    };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;

    console.error('Error updating user role:', error);

    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
      return notFound();
    }

    return { status: 500, message: 'Error interno del servidor', data: null };
  }
};

// ACTIVATE/DEACTIVATE USER
export const toggleUserStatus = async (
  userId: string,
  isActive: boolean
): Promise<ActionResponse<UserWithTenancy | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);

    if (!idSchema.safeParse(userId).success) {
      return badRequest('ID del usuario es requerido');
    }
    if (typeof isActive !== 'boolean') return badRequest('Estado inválido');

    if (userId === actor.userId) {
      return badRequest('No puedes cambiar el estado de tu propio usuario');
    }

    const existingUser = await findOrgUser(userId, actor.organizationId);
    if (!existingUser) return notFound();

    if (!isActive && (await isOrgOwner(userId, actor.organizationId))) {
      return otherOwnerResponse();
    }

    if (await belongsToAnotherOrg(userId, actor.organizationId)) {
      return sharedIdentityResponse();
    }

    const updatedUser = await prisma.user.update({
      where: { id: userId },
      data: {
        isActive,
        updatedAt: new Date(),
      },
      include: { memberships: orgMembershipInclude(actor.organizationId) },
    });

    return {
      status: 200,
      message: `Usuario ${isActive ? 'activado' : 'desactivado'} exitosamente`,
      data: composeUser(updatedUser),
    };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;

    console.error('Error toggling user status:', error);

    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
      return notFound();
    }

    return { status: 500, message: 'Error interno del servidor', data: null };
  }
};

// GET USERS BY ROLE — de la organización del actor
export const getUsersByRole = async (
  role: MembershipRole
): Promise<ActionResponse<UserWithTenancy[] | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);

    const parsedRole = roleSchema.safeParse(role);
    if (!parsedRole.success) return badRequest('Rol inválido');

    const users = await prisma.user.findMany({
      where: {
        isDeleted: false,
        isActive: true,
        memberships: {
          some: {
            organizationId: actor.organizationId,
            role: parsedRole.data,
            deletedAt: null,
            status: MembershipStatus.ACTIVE,
          },
        },
      },
      include: { memberships: orgMembershipInclude(actor.organizationId) },
      orderBy: { createdAt: 'desc' },
    });

    return {
      status: 200,
      message: `Usuarios con rol ${parsedRole.data} obtenidos exitosamente`,
      data: users.map(composeUser),
    };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    console.error('Error fetching users by role:', error);
    return { status: 500, message: 'Error interno del servidor', data: null };
  }
};

// SOFT DELETE — usuario + su membership en la organización del actor
export const softDeleteUser = async (userId: string): Promise<ActionResponse> => {
  try {
    const actor = await requireActor(OWNER_ONLY);

    if (!idSchema.safeParse(userId).success) {
      return badRequest('ID del usuario es requerido');
    }

    if (userId === actor.userId) {
      return badRequest('No puedes eliminar tu propio usuario');
    }

    const existingUser = await findOrgUser(userId, actor.organizationId);
    if (!existingUser) return notFound();

    if (await isOrgOwner(userId, actor.organizationId)) {
      return otherOwnerResponse();
    }

    if (await belongsToAnotherOrg(userId, actor.organizationId)) {
      return sharedIdentityResponse();
    }

    // Verificar si hay ventas o movimientos de stock asociados
    const salesCount = await systemDb.sale.count({ where: { userId } });
    const stockMovementsCount = await systemDb.stockMovement.count({ where: { userId } });

    if (salesCount > 0 || stockMovementsCount > 0) {
      return {
        status: 409,
        message: `No se puede eliminar el usuario. Tiene ${salesCount + stockMovementsCount
          } transacción(es) asociada(s)`,
        data: null,
      };
    }

    // #90: la baja desactiva el vendedor ligado en esta organización (sin
    // borrarlo) en la misma transacción.
    await prisma.$transaction((tx) =>
      softDeleteMember(tx, { userId, organizationId: actor.organizationId })
    );

    return {
      status: 200,
      message: 'Usuario eliminado (soft) exitosamente',
      data: null,
    };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;

    console.error('Error soft deleting user:', error);

    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
      return notFound();
    }

    return { status: 500, message: 'Error interno del servidor', data: null };
  }
};

// RESTORE — usuario + su membership en la organización del actor
export const restoreUser = async (
  userId: string
): Promise<ActionResponse<UserWithTenancy | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);

    if (!idSchema.safeParse(userId).success) {
      return badRequest('ID del usuario es requerido');
    }

    const existingUser = await findOrgUser(userId, actor.organizationId, { includeDeleted: true });
    if (!existingUser) return notFound();

    if (await belongsToAnotherOrg(userId, actor.organizationId)) {
      return sharedIdentityResponse();
    }

    // #90: reactiva el mismo vendedor ligado; no se crea otro.
    await prisma.$transaction((tx) =>
      restoreMember(tx, { userId, organizationId: actor.organizationId })
    );

    const composed = await prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: { memberships: orgMembershipInclude(actor.organizationId) },
    });

    return {
      status: 200,
      message: 'Usuario restaurado exitosamente',
      data: composeUser(composed),
    };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;

    console.error('Error restoring user:', error);

    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2025') return notFound();
      // Índice único parcial de email (usuarios vivos): se reutilizó mientras estaba borrado.
      if (error.code === 'P2002') {
        return {
          status: 409,
          message: 'Ya existe otro usuario con ese email; no se puede restaurar',
          data: null,
        };
      }
    }

    return { status: 500, message: 'Error interno del servidor', data: null };
  }
};

// HARD DELETE — solo usuarios que pertenecen únicamente a la organización del actor
export const deleteUser = async (userId: string): Promise<ActionResponse> => {
  try {
    const actor = await requireActor(OWNER_ONLY);

    if (!idSchema.safeParse(userId).success) {
      return badRequest('ID del usuario es requerido');
    }

    if (userId === actor.userId) {
      return badRequest('No puedes eliminar tu propio usuario');
    }

    const existingUser = await findOrgUser(userId, actor.organizationId, { includeDeleted: true });
    if (!existingUser) return notFound();

    if (await isOrgOwner(userId, actor.organizationId)) {
      return otherOwnerResponse();
    }

    if (await belongsToAnotherOrg(userId, actor.organizationId)) {
      return sharedIdentityResponse();
    }

    // Verificar si hay transacciones asociadas
    const salesCount = await systemDb.sale.count({ where: { userId } });
    const stockMovementsCount = await systemDb.stockMovement.count({ where: { userId } });

    if (salesCount > 0 || stockMovementsCount > 0) {
      return {
        status: 409,
        message: `No se puede eliminar permanentemente el usuario. Tiene transacciones o movimientos asociados. Use eliminación suave en su lugar.`,
        data: null,
      };
    }

    // #90: el vendedor ligado (FK RESTRICT) bloquea el borrado duro; se explica
    // en vez del 409 genérico.
    const linkedSellerCount = await systemDb.seller.count({ where: { userId } });
    if (linkedSellerCount > 0) {
      return { status: 409, message: SELLER_LINKED_MESSAGE, data: null };
    }

    // Memberships y sesiones caen por FK ON DELETE CASCADE. Las conexiones de
    // asistente se revocan antes (#336): sus tokens (FK RESTRICT) lo bloquean.
    await prisma.$transaction(async (tx) => {
      await revokeAssistantConnections(tx, { userId, organizationId: actor.organizationId });
      await tx.user.delete({ where: { id: userId } });
    });

    return {
      status: 200,
      message: 'Usuario eliminado permanentemente',
      data: null,
    };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;

    console.error('Error deleting user:', error);

    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2025') return notFound();
      if (error.code === 'P2003') {
        return {
          status: 409,
          message: violatedConstraint(error.meta).includes('sellers')
            ? SELLER_LINKED_MESSAGE
            : 'No se puede eliminar el usuario porque tiene registros asociados',
          data: null,
        };
      }
    }

    return { status: 500, message: 'Error interno del servidor', data: null };
  }
};
