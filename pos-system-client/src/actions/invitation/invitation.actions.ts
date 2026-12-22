'use server';

import { MembershipRole } from '@pos/core/prisma/client';
import { findPendingInvitations, type Invitation } from '@pos/core/invitations';
import { ActionResponse } from '@/interfaces';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { prisma } from '../utils';
import { ruleResponse } from '../transaction-errors';

export type InvitationView = Invitation;

const OWNER_ONLY = { roles: [MembershipRole.OWNER] } as const;

const handleError = (error: unknown, context: string) => {
  const denied = actorErrorResponse(error) ?? ruleResponse(error);
  if (denied) return denied;
  console.error(`Error ${context}:`, error);
  return { status: 500, message: 'Error interno del servidor', data: null };
};

export const getPendingInvitations = async (): Promise<ActionResponse<InvitationView[] | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);

    const invitations = await findPendingInvitations(prisma, actor);

    return { status: 200, message: 'Invitaciones obtenidas exitosamente', data: invitations };
  } catch (error) {
    return handleError(error, 'fetching invitations');
  }
};
