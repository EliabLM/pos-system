import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { RuleError } from '../../domain/errors.js';
import { systemDb } from '../prisma/db.js';
import { runIdempotent } from '../prisma/idempotency.js';

/**
 * Asistentes conectados (#336): a person sees the assistant connections they
 * gave and disconnects them.
 *
 * A person's connections span every organization they connected, whichever one
 * the session works in, so they are read with `systemDb`: every query here is
 * limited to the actor's own `userId`.
 */

export const CONNECTION_NOT_FOUND_MESSAGE = 'No encontramos esa conexión';

/** The scope of Operar; without it the connection only reads (Consultar). */
const WRITE_SCOPE = 'pos:write';

export interface OwnAssistantConnection {
  id: string;
  /** The name the assistant gives itself, and the domain that identifies it. */
  assistant: { name: string; domain: string };
  organization: { id: string; name: string };
  access: 'READ' | 'OPERATE';
  connectedAt: Date;
  /** Its last request; null when it has made none. */
  lastUsedAt: Date | null;
}

/** The domain of a `client_id` (the URL of the assistant's metadata document). */
const domainOf = (clientId: string) => (URL.canParse(clientId) ? new URL(clientId).host : clientId);

/** The actor's connections, the newest first. */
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
      // Better Auth always writes it; the column admits null.
      connectedAt: consent.createdAt ?? new Date(0),
      lastUsedAt: consent.lastUsedAt,
    };
  });
}

type ConnectionTables = Pick<Prisma.TransactionClient, 'oauthConsent' | 'oauthRefreshToken' | 'oauthAccessToken'>;

/**
 * Removes the tokens and then the consent. Deleted, not marked revoked: Better
 * Auth reads a revoked refresh token used again as theft and drops every token
 * of that person and assistant, also those of another organization.
 */
async function removeConnections(db: ConnectionTables, where: { userId: string; referenceId: string; clientId?: string }) {
  await db.oauthAccessToken.deleteMany({ where });
  await db.oauthRefreshToken.deleteMany({ where });
  await db.oauthConsent.deleteMany({ where });
}

async function disconnect(db: ConnectionTables, actor: Actor, connectionId: string): Promise<void> {
  const consent = await db.oauthConsent.findFirst({
    where: { id: connectionId, userId: actor.userId },
    select: { clientId: true, referenceId: true },
  });
  if (!consent) throw new RuleError('NOT_FOUND', CONNECTION_NOT_FOUND_MESSAGE);
  await removeConnections(db, { userId: actor.userId, ...consent });
}

/**
 * Disconnects one of the actor's connections: the assistant's next request
 * fails and it has to connect again. Another person's is not found.
 */
export async function disconnectAssistant(actor: Actor, connectionId: string): Promise<void> {
  await systemDb.$transaction((tx) => disconnect(tx, actor, connectionId));
}

/** `disconnectAssistant` once per `Idempotency-Key` (ADR 0003), answering what the entry gives. */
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

/**
 * Every connection a person has in an organization: what giving up their
 * membership revokes, so that restoring it does not bring them back. Takes the
 * transaction of the entry.
 */
export async function revokeAssistantConnections(
  db: ConnectionTables,
  { userId, organizationId }: { userId: string; organizationId: string },
): Promise<void> {
  await removeConnections(db, { userId, referenceId: organizationId });
}

/** How precise the last use is: one write per connection and minute at most. */
const LAST_USE_PRECISION_MS = 60 * 1000;

/** Records a request of the assistant. With the tenant client of the entry, after resolving the actor. */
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
