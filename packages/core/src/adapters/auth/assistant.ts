import type { PrismaClient } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { systemDb } from '../prisma/db.js';
import { ACTIVE_MEMBERSHIP_ORDER, ACTIVE_MEMBERSHIP_WHERE } from '../prisma/membership-rules.js';

export interface ConnectableOrganization {
  id: string;
  name: string;
  role: Actor['role'];
}

export async function listConnectableOrganizations(userId: string): Promise<ConnectableOrganization[]> {
  const memberships = await systemDb.membership.findMany({
    where: { userId, ...ACTIVE_MEMBERSHIP_WHERE },
    orderBy: ACTIVE_MEMBERSHIP_ORDER,
    select: { role: true, organization: { select: { id: true, name: true } } },
  });
  return memberships.map(({ role, organization }) => ({ ...organization, role }));
}

export async function canConnectOrganization(userId: string, organizationId: string): Promise<boolean> {
  const organizations = await listConnectableOrganizations(userId);
  return organizations.some((organization) => organization.id === organizationId);
}

export async function findAssistantClient(clientId: string): Promise<{ clientId: string; name: string | null } | null> {
  return systemDb.oauthClient.findUnique({
    where: { clientId },
    select: { clientId: true, name: true },
  });
}

export interface AssistantConnection {
  id: string;
  clientId: string;
  scopes: string[];
}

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

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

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
