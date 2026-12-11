'use server';

import { headers } from 'next/headers';
import { MembershipRole } from '@pos/core/prisma/client';
import {
  cancelInvitation as cancelOrganizationInvitation,
  createInvitation as createOrganizationInvitation,
  findPendingInvitations,
  type Invitation,
} from '@pos/core/invitations';
import { ActionResponse } from '@/interfaces';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { auth } from '@/lib/auth/better-auth';
import { prisma } from '../utils';
import { ruleResponse } from '../transaction-errors';
import { createInvitationInputSchema, invitationIdSchema } from './invitation.schemas';

// ============================================================
// Invitaciones (#20). Los administradores entran solo por invitación del propietario:
// el propietario crea una invitación para un correo y copia el enlace
// /invitacion/<id> (no hay servicio de correo). Las reglas viven en
// `@pos/core/invitations` (#356), las mismas que usa la API; estas actions
// validan la entrada y traducen la respuesta.
// ============================================================

export type InvitationView = Invitation;

const OWNER_ONLY = { roles: [MembershipRole.OWNER] } as const;

const badRequest = (message: string) => ({ status: 400, message, data: null });

const handleError = (error: unknown, context: string) => {
  const denied = actorErrorResponse(error) ?? ruleResponse(error);
  if (denied) return denied;
  console.error(`Error ${context}:`, error);
  return { status: 500, message: 'Error interno del servidor', data: null };
};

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

    const session = { auth, headers: await headers() };
    const invitation = await createOrganizationInvitation(prisma, actor, session, parsed.data);

    return {
      status: 201,
      message: 'Invitación creada. Copia el enlace y compártelo con el administrador',
      data: invitation,
    };
  } catch (error) {
    return handleError(error, 'creating invitation');
  }
};

// GET MANY — invitaciones pendientes y vigentes de la organización del actor
export const getPendingInvitations = async (): Promise<ActionResponse<InvitationView[] | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);

    const invitations = await findPendingInvitations(prisma, actor);

    return { status: 200, message: 'Invitaciones obtenidas exitosamente', data: invitations };
  } catch (error) {
    return handleError(error, 'fetching invitations');
  }
};

// CANCEL — el propietario revoca una invitación pendiente de su organización
export const cancelInvitation = async (invitationId: string): Promise<ActionResponse> => {
  try {
    const actor = await requireActor(OWNER_ONLY);

    const parsedId = invitationIdSchema.safeParse(invitationId);
    if (!parsedId.success) return badRequest('ID de invitación inválido');

    await cancelOrganizationInvitation(prisma, actor, { auth, headers: await headers() }, parsedId.data);

    return { status: 200, message: 'Invitación revocada', data: null };
  } catch (error) {
    return handleError(error, 'canceling invitation');
  }
};
