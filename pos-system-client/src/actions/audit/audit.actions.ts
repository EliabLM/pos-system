'use server';

import { MembershipRole } from '@pos/core/prisma/client';
import { findAuditLogs, type AuditEntryView } from '@pos/core/audit-queries';
import { ActionResponse } from '@/interfaces';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { internalError, invalidInput, pageArgs, type PaginationInput } from '../common.schemas';
import { prisma } from '../utils';

export type AuditEntry = AuditEntryView;

/** Audit trail (#27) of the actor's organization, newest first. Owner only; the rules are in the core. */
export const getAuditLogs = async (
  pagination?: PaginationInput
): Promise<ActionResponse<{ entries: AuditEntry[]; total: number } | null>> => {
  try {
    const actor = await requireActor({ roles: [MembershipRole.OWNER] });
    const page = pageArgs(pagination);
    if (!page) return invalidInput('Paginación inválida');

    return {
      status: 200,
      message: 'Eventos de auditoría obtenidos exitosamente',
      data: await findAuditLogs(prisma, actor, page),
    };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    console.error('Error fetching audit logs:', error);
    return internalError();
  }
};
