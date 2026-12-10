import type { PrismaClient } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { systemDb } from '../prisma/db.js';
import { ACTIVE_MEMBERSHIP_ORDER, ACTIVE_MEMBERSHIP_WHERE } from '../prisma/membership-rules.js';

/**
 * Assistant connections (#332, GLOSSARY.md): a person lets an assistant (an AI
 * application such as Claude) consult or operate one organization on their
 * behalf. Better Auth's OAuth provider stores the permission as a consent whose
 * reference is that organization; the tokens it issues name the same one.
 *
 * What runs while connecting, before any organization is chosen, reads
 * `systemDb`; what runs on each MCP call goes through the actor and the
 * tenant-scoped client of the entry.
 */

/** An organization the person may connect an assistant to. */
export interface ConnectableOrganization {
  id: string;
  name: string;
  role: Actor['role'];
}

/** The organizations where the person has an ACTIVE membership, the oldest first. */
export async function listConnectableOrganizations(userId: string): Promise<ConnectableOrganization[]> {
  const memberships = await systemDb.membership.findMany({
    where: { userId, ...ACTIVE_MEMBERSHIP_WHERE },
    orderBy: ACTIVE_MEMBERSHIP_ORDER,
    select: { role: true, organization: { select: { id: true, name: true } } },
  });
  return memberships.map(({ role, organization }) => ({ ...organization, role }));
}

/** True when the person may connect an assistant to that organization. */
export async function canConnectOrganization(userId: string, organizationId: string): Promise<boolean> {
  const organizations = await listConnectableOrganizations(userId);
  return organizations.some((organization) => organization.id === organizationId);
}

/** The assistant that asks for access, as its metadata document names it. */
export async function findAssistantClient(clientId: string): Promise<{ clientId: string; name: string | null } | null> {
  return systemDb.oauthClient.findUnique({
    where: { clientId },
    select: { clientId: true, name: true },
  });
}

/** The connection a token belongs to: its id and the scopes the person accepted. */
export interface AssistantConnection {
  id: string;
  clientId: string;
  scopes: string[];
}

/**
 * The actor's connection with that assistant, or null once it was disconnected
 * (or never existed). Read with the client of the entry after resolving the
 * actor, so RLS limits it to the actor's organization.
 */
export async function findAssistantConnection(
  db: Pick<PrismaClient, 'oauthConsent'>,
  actor: Actor,
  clientId: string,
): Promise<AssistantConnection | null> {
  const consent = await db.oauthConsent.findFirst({
    where: { clientId, userId: actor.userId, referenceId: actor.organizationId },
    select: { id: true, clientId: true, scopes: true },
  });
  if (!consent) return null;
  return { id: consent.id, clientId: consent.clientId, scopes: stringList(consent.scopes) };
}

/** A list column of the OAuth server (jsonb): its strings, or none. */
function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

/**
 * While connecting, the person with several organizations picks one: the
 * browser session that signed in on the API's login page starts working in it,
 * and the consent that follows is stored for it. False (nothing changes) when
 * the person cannot connect that organization.
 */
export async function chooseConnectionOrganization(input: {
  sessionId: string;
  userId: string;
  organizationId: string;
}): Promise<boolean> {
  if (!(await canConnectOrganization(input.userId, input.organizationId))) return false;
  const { count } = await systemDb.session.updateMany({
    where: { id: input.sessionId, userId: input.userId },
    data: { activeOrganizationId: input.organizationId },
  });
  return count === 1;
}
