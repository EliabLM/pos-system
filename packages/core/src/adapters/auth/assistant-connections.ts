import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { RuleError } from '../../domain/errors.js';
import { systemDb } from '../prisma/db.js';
import { audit, auditValues } from '../prisma/audit.js';
import { runIdempotent } from '../prisma/idempotency.js';

export const CONNECTION_NOT_FOUND_MESSAGE = 'No encontramos esa conexión';

const WRITE_SCOPE = 'pos:write';

export interface OwnAssistantConnection {
  id: string;
  assistant: { name: string; domain: string };
  organization: { id: string; name: string };
  access: 'READ' | 'OPERATE';
  connectedAt: Date;
  lastUsedAt: Date | null;
}

const domainOf = (clientId: string) => (URL.canParse(clientId) ? new URL(clientId).host : clientId);

export async function listOwnAssistantConnections(actor: Actor): Promise<OwnAssistantConnection[]> {
  const consents = await systemDb.oauthConsent.findMany({
    where: { userId: actor.userId },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: {
      id: true,
      clientId: true,
      scopes: true,
      createdAt: true,
      lastUsedAt: true,
      client: { select: { name: true } },
      organization: { select: { id: true, name: true } },
    },
  });
  return consents.map((consent) => {
    const domain = domainOf(consent.clientId);
    return {
      id: consent.id,
      assistant: { name: consent.client.name?.trim() || domain, domain },
      organization: consent.organization,
      access: Array.isArray(consent.scopes) && consent.scopes.includes(WRITE_SCOPE) ? 'OPERATE' : 'READ',
      connectedAt: consent.createdAt ?? new Date(0),
      lastUsedAt: consent.lastUsedAt,
    };
  });
}

type ConnectionTables = Pick<Prisma.TransactionClient, 'oauthConsent' | 'oauthRefreshToken' | 'oauthAccessToken'>;
type DisconnectTables = ConnectionTables & Pick<Prisma.TransactionClient, 'auditLog'>;

async function removeConnections(db: ConnectionTables, where: { userId: string; referenceId: string; clientId?: string }) {
  await db.oauthAccessToken.deleteMany({ where });
  await db.oauthRefreshToken.deleteMany({ where });
  const { count } = await db.oauthConsent.deleteMany({ where });
  return count;
}

async function disconnect(db: DisconnectTables, actor: Actor, connectionId: string): Promise<void> {
  const consent = await db.oauthConsent.findFirst({
    where: { id: connectionId, userId: actor.userId },
    select: { clientId: true, referenceId: true, scopes: true, createdAt: true },
  });
  if (!consent) throw new RuleError('NOT_FOUND', CONNECTION_NOT_FOUND_MESSAGE);
  await removeConnections(db, { userId: actor.userId, clientId: consent.clientId, referenceId: consent.referenceId });
  await audit(
    db,
    { userId: actor.userId, organizationId: consent.referenceId, channel: actor.channel },
    'assistant_connection.deleted',
    {
      targetType: 'assistant_connection',
      targetId: connectionId,
      oldValues: auditValues({
        clientId: consent.clientId,
        access: Array.isArray(consent.scopes) && consent.scopes.includes(WRITE_SCOPE) ? 'OPERATE' : 'READ',
        connectedAt: consent.createdAt,
      }),
    },
  );
}

export async function disconnectAssistant(actor: Actor, connectionId: string): Promise<void> {
  await systemDb.$transaction((tx) => disconnect(tx, actor, connectionId));
}

export function disconnectAssistantOnce<Response extends { status: number; body: unknown }>(
  actor: Actor,
  { key, connectionId }: { key: string; connectionId: string },
  answer: () => Response,
): Promise<Response> {
  return runIdempotent(
    systemDb,
    actor,
    { key, operation: 'disconnectAssistant', payload: { connectionId } },
    async (tx) => {
      await disconnect(tx, actor, connectionId);
      return answer();
    },
  );
}

export async function revokeAssistantConnections(
  db: ConnectionTables,
  { userId, organizationId }: { userId: string; organizationId: string },
): Promise<number> {
  return removeConnections(db, { userId, referenceId: organizationId });
}

const LAST_USE_PRECISION_MS = 60 * 1000;

export async function recordAssistantUse(db: Pick<PrismaClient, 'oauthConsent'>, connectionId: string): Promise<void> {
  const now = new Date();
  await db.oauthConsent.updateMany({
    where: {
      id: connectionId,
      OR: [{ lastUsedAt: null }, { lastUsedAt: { lt: new Date(now.getTime() - LAST_USE_PRECISION_MS) } }],
    },
    data: { lastUsedAt: now },
  });
}
