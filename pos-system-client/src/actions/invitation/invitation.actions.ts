'use server';

import { headers } from 'next/headers';
import { MembershipRole } from '@pos/core/prisma/client';
import { ActionResponse } from '@/interfaces';
import { auditSafely } from '@pos/core/audit';
import { findAssignableStore, STORE_NOT_AVAILABLE_MESSAGE } from '@/lib/assignable-store';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { auth } from '@/lib/auth/better-auth';
import { prisma } from '../utils';
import { createInvitationInputSchema, invitationIdSchema } from './invitation.schemas';

// ============================================================
// Invitaciones (#20). Los administradores entran solo por invitación del propietario:
// el propietario crea una invitación para un correo y copia el enlace
// /invitacion/<id> (no hay servicio de correo). El plugin organization de
// Better Auth guarda la invitación y, al aceptarla, crea la membresía ADMIN.
// La organización sale del actor y el rol es siempre ADMIN.
// ============================================================

export interface InvitationView {
  id: string;
  email: string;
  expiresAt: Date;
  /** Store the invited administrator will operate (#89); null for older invitations. */
  store: { id: string; name: string } | null;
}

const OWNER_ONLY = { roles: [MembershipRole.OWNER] } as const;

const PLUGIN_ERRORS: Record<string, { status: number; message: string }> = {
  USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION: { status: 409, message: 'Ese correo ya pertenece a la organización' },
  INVITATION_LIMIT_REACHED: { status: 409, message: 'Se alcanzó el límite de invitaciones pendientes' },
};

const pluginErrorCode = (error: unknown): string | undefined => {
  if (!error || typeof error !== 'object' || !('body' in error)) return undefined;
  const body = (error as { body?: unknown }).body;
  if (!body || typeof body !== 'object' || !('code' in body)) return undefined;
  const code = (body as { code?: unknown }).code;
  return typeof code === 'string' ? code : undefined;
};

const badRequest = (message: string) => ({ status: 400, message, data: null });

const DELETED_MEMBER_MESSAGE =
  'Ese correo es de un usuario que existe pero fue eliminado. Restáuralo desde Usuarios en lugar de invitarlo';

/**
 * The plugin does not know the soft delete: a deleted membership still counts
 * as "already a member". Tell the OWNER to restore it instead.
 */
const isDeletedMember = async (email: string, organizationId: string) =>
  !(await prisma.membership.findFirst({
    where: { organizationId, deletedAt: null, user: { email, isDeleted: false } },
    select: { id: true },
  }));

// CREATE — el propietario invita un correo a SU organización como administrador,
// con la tienda que operará (#89). Sin tienda activa de la organización, 400.
export const createInvitation = async (input: {
  email: string;
  storeId: string;
}): Promise<ActionResponse<InvitationView | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);

    const parsed = createInvitationInputSchema.safeParse(input);
    if (!parsed.success) return badRequest(parsed.error.issues[0]?.message ?? 'Datos inválidos');

    const { email, storeId } = parsed.data;
    const store = await findAssignableStore(prisma, storeId, actor.organizationId);
    if (!store) return badRequest(STORE_NOT_AVAILABLE_MESSAGE);

    // Re-inviting the same e-mail cancels the previous pending invitation.
    const invitation = await auth.api
      .createInvitation({
        headers: await headers(),
        body: { email, role: MembershipRole.ADMIN, organizationId: actor.organizationId, storeId: store.id },
      })
      .catch(async (error: unknown) => {
        if (
          pluginErrorCode(error) === 'USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION' &&
          (await isDeletedMember(email, actor.organizationId))
        ) {
          return null;
        }
        throw error;
      });
    if (!invitation) return { status: 409, message: DELETED_MEMBER_MESSAGE, data: null };

    await auditSafely(prisma, actor, 'invitation.created', {
      targetType: 'invitation',
      targetId: invitation.id,
      storeId: store.id,
      newValues: { email: invitation.email, role: MembershipRole.ADMIN },
    });

    return {
      status: 201,
      message: 'Invitación creada. Copia el enlace y compártelo con el administrador',
      data: { id: invitation.id, email: invitation.email, expiresAt: invitation.expiresAt, store: { id: store.id, name: store.name } },
    };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    const known = PLUGIN_ERRORS[pluginErrorCode(error) ?? ''];
    if (known) return { ...known, data: null };
    console.error('Error creating invitation:', error);
    return { status: 500, message: 'Error interno del servidor', data: null };
  }
};

// GET MANY — invitaciones pendientes y vigentes de la organización del actor
export const getPendingInvitations = async (): Promise<ActionResponse<InvitationView[] | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);

    const invitations = await prisma.invitation.findMany({
      where: { organizationId: actor.organizationId, status: 'pending', expiresAt: { gt: new Date() } },
      select: { id: true, email: true, expiresAt: true, store: { select: { id: true, name: true } } },
      orderBy: { createdAt: 'desc' },
    });

    return { status: 200, message: 'Invitaciones obtenidas exitosamente', data: invitations };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    console.error('Error fetching invitations:', error);
    return { status: 500, message: 'Error interno del servidor', data: null };
  }
};

// CANCEL — el propietario revoca una invitación pendiente de su organización
export const cancelInvitation = async (invitationId: string): Promise<ActionResponse> => {
  try {
    const actor = await requireActor(OWNER_ONLY);

    const parsedId = invitationIdSchema.safeParse(invitationId);
    if (!parsedId.success) return badRequest('ID de invitación inválido');

    const invitation = await prisma.invitation.findFirst({
      where: { id: parsedId.data, organizationId: actor.organizationId, status: 'pending' },
      select: { id: true, email: true, role: true, storeId: true },
    });
    if (!invitation) return { status: 404, message: 'Invitación no encontrada', data: null };

    await auth.api.cancelInvitation({ headers: await headers(), body: { invitationId: invitation.id } });
    await auditSafely(prisma, actor, 'invitation.cancelled', {
      targetType: 'invitation',
      targetId: invitation.id,
      storeId: invitation.storeId,
      oldValues: { email: invitation.email, role: invitation.role },
    });

    return { status: 200, message: 'Invitación revocada', data: null };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    console.error('Error canceling invitation:', error);
    return { status: 500, message: 'Error interno del servidor', data: null };
  }
};
