'use server';

import { MembershipRole, Prisma } from '@pos/core/prisma/client';
import { ActionResponse } from '@/interfaces';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import type { AuditEvent } from '@pos/core/audit';
import { internalError, invalidInput, pageArgs, type PaginationInput } from '../common.schemas';
import { prisma } from '../utils';

export interface AuditEntry {
  id: string;
  createdAt: Date;
  event: AuditEvent | null;
  actorName: string | null;
  /** Name of the affected product or user, when the event is about one. */
  targetName: string | null;
  oldValues: Prisma.JsonValue;
  newValues: Prisma.JsonValue;
  /** Name of the assistant that acted for the user (channel «Asistente», #334); null in the web or the app. */
  assistant: string | null;
  /**
   * Domain of the assistant's `client_id` (#335). The name is whatever the
   * assistant says it is; the domain is where its metadata really comes from.
   */
  assistantDomain: string | null;
}

const eventOf = (metadata: Prisma.JsonValue): AuditEvent | null => {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return null;
  return typeof metadata.event === 'string' ? (metadata.event as AuditEvent) : null;
};

const hostOf = (url: string): string | null => {
  try {
    return new URL(url).host || null;
  } catch {
    return null;
  }
};

/** The assistant of an entry written through the MCP: `metadata.channel` is `ASSISTANT`. */
const assistantOf = (metadata: Prisma.JsonValue): Pick<AuditEntry, 'assistant' | 'assistantDomain'> => {
  const none = { assistant: null, assistantDomain: null };
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return none;
  if (metadata.channel !== 'ASSISTANT') return none;
  const assistant = metadata.assistant;
  const known = assistant && typeof assistant === 'object' && !Array.isArray(assistant) ? assistant : {};
  return {
    assistant: typeof known.name === 'string' ? known.name : 'Asistente',
    assistantDomain: typeof known.clientId === 'string' ? hostOf(known.clientId) : null,
  };
};

/**
 * Audit trail (#27) of the actor's organization, newest first. Owner only: the
 * administrator runs a single store and does not supervise the organization.
 * `targetId` stays on the server (an invitation id is the secret of its link).
 */
export const getAuditLogs = async (
  pagination?: PaginationInput
): Promise<ActionResponse<{ entries: AuditEntry[]; total: number } | null>> => {
  try {
    const actor = await requireActor({ roles: [MembershipRole.OWNER] });
    const page = pageArgs(pagination);
    if (!page) return invalidInput('Paginación inválida');

    const where = { organizationId: actor.organizationId };
    const [total, rows] = await Promise.all([
      prisma.auditLog.count({ where }),
      prisma.auditLog.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        include: { user: { select: { name: true } } },
        ...page,
      }),
    ]);

    const targetIds = (type: string) =>
      rows.flatMap((row) => (row.targetType === type && row.targetId ? [row.targetId] : []));
    const [products, users] = await Promise.all([
      prisma.product.findMany({
        where: { id: { in: targetIds('product') }, organizationId: actor.organizationId },
        select: { id: true, name: true },
      }),
      prisma.user.findMany({
        where: { id: { in: targetIds('user') }, memberships: { some: { organizationId: actor.organizationId } } },
        select: { id: true, name: true },
      }),
    ]);
    const names = new Map([...products, ...users].map((target) => [target.id, target.name]));

    return {
      status: 200,
      message: 'Eventos de auditoría obtenidos exitosamente',
      data: {
        total,
        entries: rows.map((row) => ({
          id: row.id,
          createdAt: row.createdAt,
          event: eventOf(row.metadata),
          actorName: row.user?.name ?? null,
          targetName: (row.targetId && names.get(row.targetId)) || null,
          oldValues: row.oldValues,
          newValues: row.newValues,
          ...assistantOf(row.metadata),
        })),
      },
    };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    console.error('Error fetching audit logs:', error);
    return internalError();
  }
};
