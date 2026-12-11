'use server';

import { MembershipRole, Prisma } from '@pos/core/prisma/client';
import { RuleError } from '@pos/core/errors';
import {
  findMembers,
  getMember,
  removeMember,
  setMemberActive,
  updateMember,
  USER_NOT_FOUND_MESSAGE,
  type UserWithTenancy as MemberWithTenancy,
} from '@pos/core/users';
import { ActionResponse } from '@/interfaces';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { prisma } from '../utils';
import { ruleErrorResponse } from '../transaction-errors';
import { idSchema, updateUserInputSchema, userFiltersSchema } from './user.schemas';

// ============================================================
// D3.3: users es identidad global; la tenancy (org, store, role) vive en
// memberships. Las reglas viven en `@pos/core/users` (#355), las mismas que usa
// la API; estas actions validan la entrada y traducen la respuesta.
//
// Autorización (#11): todo sale de requireActor(). Solo el propietario gestiona
// usuarios y solo los de SU organización; no hay acciones multi-organización.
// Los administradores entran solo por invitación (#20, src/actions/invitation).
// ============================================================

/** The person as the web shows it: the user with the membership of the actor's organization. */
export type UserWithTenancy = MemberWithTenancy;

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

const badRequest = (message: string) => ({ status: 400, message, data: null });
const notFound = () => ({ status: 404, message: USER_NOT_FOUND_MESSAGE, data: null });
const firstIssue = (error: { issues: Array<{ message: string }> }) =>
  error.issues[0]?.message ?? 'Datos inválidos';

const handleError = (error: unknown, context: string) => {
  const denied = actorErrorResponse(error);
  if (denied) return denied;
  if (error instanceof RuleError) return ruleErrorResponse(error);
  console.error(`Error ${context}:`, error);
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2025') return notFound();
    if (error.code === 'P2003') return badRequest('Una de las referencias especificadas no existe');
  }
  return { status: 500, message: 'Error interno del servidor', data: null };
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

    const users = await findMembers(prisma, actor, parsed.data ?? {}, { includeDeleted });
    return { status: 200, message: 'Usuarios obtenidos exitosamente', data: users };
  } catch (error) {
    return handleError(error, 'fetching users');
  }
};

// GET ONE — el propietario ve usuarios de su organización; el administrador solo a sí mismo
export const getUserById = async (
  userId: string
): Promise<ActionResponse<UserWithTenancy | null>> => {
  try {
    const actor = await requireActor();
    if (!idSchema.safeParse(userId).success) return badRequest('ID del usuario es requerido');

    const user = await getMember(prisma, actor, userId);
    return { status: 200, message: 'Usuario obtenido exitosamente', data: user };
  } catch (error) {
    return handleError(error, 'fetching user');
  }
};

// UPDATE — campos de identidad en users; role/store en el membership de la org
export const updateUser = async (
  userId: string,
  updateData: UpdateUserInput
): Promise<ActionResponse<UserWithTenancy | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    if (!idSchema.safeParse(userId).success) return badRequest('ID del usuario es requerido');

    const parsed = updateUserInputSchema.safeParse(updateData);
    if (!parsed.success) return badRequest(firstIssue(parsed.error));

    const user = await updateMember(prisma, actor, userId, parsed.data);
    return { status: 200, message: 'Usuario actualizado exitosamente', data: user };
  } catch (error) {
    return handleError(error, 'updating user');
  }
};

// ACTIVATE/DEACTIVATE USER
export const toggleUserStatus = async (
  userId: string,
  isActive: boolean
): Promise<ActionResponse<UserWithTenancy | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    if (!idSchema.safeParse(userId).success) return badRequest('ID del usuario es requerido');
    if (typeof isActive !== 'boolean') return badRequest('Estado inválido');

    const user = await setMemberActive(prisma, actor, userId, isActive);
    return {
      status: 200,
      message: `Usuario ${isActive ? 'activado' : 'desactivado'} exitosamente`,
      data: user,
    };
  } catch (error) {
    return handleError(error, 'toggling user status');
  }
};

// SOFT DELETE — la baja: usuario + su membership en la organización del actor,
// con su vendedor, sus sesiones y sus asistentes (#90, #336)
export const softDeleteUser = async (userId: string): Promise<ActionResponse> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    if (!idSchema.safeParse(userId).success) return badRequest('ID del usuario es requerido');

    await removeMember(prisma, actor, userId);
    return { status: 200, message: 'Usuario eliminado (soft) exitosamente', data: null };
  } catch (error) {
    return handleError(error, 'soft deleting user');
  }
};
