import { buildActorResolver, type ActorResolver } from '../../application/resolve-actor.js';
import { sessionChannel } from '../../domain/actor.js';
import { systemDb } from '../prisma/db.js';
import { ACTIVE_MEMBERSHIP_ORDER, ACTIVE_MEMBERSHIP_WHERE } from '../prisma/membership-rules.js';

export type { ActorResolver, HeadersSource } from '../../application/resolve-actor.js';

export interface SessionApi {
  api: {
    getSession: (input: { headers: Headers }) => Promise<{
      user: { id: string };
      session: { activeOrganizationId?: string | null | undefined; channel?: unknown };
    } | null>;
  };
}

export function createActorResolver(auth: SessionApi): ActorResolver {
  return buildActorResolver({
    readSession: async (headers) => {
      const session = await auth.api.getSession({ headers });
      if (!session) return null;
      return {
        userId: session.user.id,
        activeOrganizationId: session.session.activeOrganizationId ?? null,
        channel: sessionChannel(session.session.channel),
      };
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
