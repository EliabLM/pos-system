'use server';

import { MembershipRole } from '@pos/core/prisma/client';
import { getAuditLog, listAuditLogs, type AuditEntryDetail, type AuditEntryView } from '@pos/core/audit-queries';
import { InvalidCursorError } from '@pos/core/pagination';
import { ActionResponse } from '@/interfaces';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { firstIssue, idSchema, internalError, invalidInput } from '../common.schemas';
import { prisma } from '../utils';
import { auditPageSchema, type AuditPageInput } from './audit.schemas';

export type AuditEntry = AuditEntryView;
export type AuditDetail = AuditEntryDetail;

const OWNER_ONLY = { roles: [MembershipRole.OWNER] } as const;

const handleError = (error: unknown, context: string) => {
  const denied = actorErrorResponse(error);
  if (denied) return denied;
  if (error instanceof InvalidCursorError) return invalidInput(error.message);
  console.error(`Error ${context}:`, error);
  return internalError();
};

export const getAuditLogs = async (
  input?: AuditPageInput
): Promise<ActionResponse<{ entries: AuditEntry[]; nextCursor: string | null } | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    const parsed = auditPageSchema.safeParse(input ?? {});
    if (!parsed.success) return invalidInput(firstIssue(parsed.error));
    const { filters, cursor, limit } = parsed.data;
    const page = await listAuditLogs(prisma, actor, filters, { cursor, limit });
    return {
      status: 200,
      message: 'Bitácora obtenida exitosamente',
      data: { entries: page.data, nextCursor: page.nextCursor },
    };
  } catch (error) {
    return handleError(error, 'fetching audit logs');
  }
};

export const getAuditLogDetail = async (id: string): Promise<ActionResponse<AuditDetail | null>> => {
  try {
    const actor = await requireActor(OWNER_ONLY);
    if (!idSchema.safeParse(id).success) return invalidInput('ID inválido');
    const detail = await getAuditLog(prisma, actor, id);
    if (!detail) return { status: 404, message: 'No encontramos ese registro de la Bitácora', data: null };
    return { status: 200, message: 'Registro obtenido exitosamente', data: detail };
  } catch (error) {
    return handleError(error, 'fetching audit log');
  }
};
