import { buildActorResolver, type ActorResolver } from '../../application/resolve-actor.js';
import type { EntryChannel } from '../../domain/actor.js';
import { systemDb } from '../prisma/db.js';
import { ACTIVE_MEMBERSHIP_ORDER, ACTIVE_MEMBERSHIP_WHERE } from '../prisma/membership-rules.js';

export type { ActorResolver, HeadersSource } from '../../application/resolve-actor.js';

/** What the actor needs from the Better Auth instance of an entry (see auth.ts). */
export interface SessionApi {
  entryChannel?: EntryChannel | undefined;
  api: {
    getSession: (input: { headers: Headers }) => Promise<{
      user: { id: string };
      session: { activeOrganizationId?: string | null | undefined };
    } | null>;
  };
}

/**
 * Actor over Better Auth and the database. The session cookie is looked up in
 * the `sessions` table on every call (no cookie cache), so a session closed with
 * logout or deleted in the database stops authenticating immediately (#19).
 */
export function createActorResolver(auth: SessionApi): ActorResolver {
  return buildActorResolver({
    channel: auth.entryChannel,
    readSession: async (headers) => {
      const session = await auth.api.getSession({ headers });
      if (!session) return null;
      return { userId: session.user.id, activeOrganizationId: session.session.activeOrganizationId ?? null };
    },
    isActiveUser: async (userId) => {
      const user = await systemDb.user.findFirst({
        where: { id: userId, isDeleted: false, isActive: true },
        select: { id: true },
      });
      return user !== null;
    },
    findActiveMembership: async (userId, activeOrganizationId) => {
      const membership = await systemDb.membership.findFirst({
        where: {
          userId,
          ...(activeOrganizationId ? { organizationId: activeOrganizationId } : {}),
          ...ACTIVE_MEMBERSHIP_WHERE,
        },
        orderBy: ACTIVE_MEMBERSHIP_ORDER,
        select: { organizationId: true, role: true, defaultStoreId: true },
      });
      return membership
        ? { organizationId: membership.organizationId, role: membership.role, storeId: membership.defaultStoreId }
        : null;
    },
    hasMembership: async (userId) => {
      const membership = await systemDb.membership.findFirst({
        where: { userId, deletedAt: null },
        select: { organizationId: true },
      });
      return membership !== null;
    },
    isOrganizationUsable: async (userId) => {
      const membership = await systemDb.membership.findFirst({
        where: { userId, deletedAt: null },
        orderBy: ACTIVE_MEMBERSHIP_ORDER,
        select: { status: true, organization: { select: { isActive: true, isDeleted: true } } },
      });
      return Boolean(membership && membership.organization.isActive && !membership.organization.isDeleted);
    },
  });
}
