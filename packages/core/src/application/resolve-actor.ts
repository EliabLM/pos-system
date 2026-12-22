import {
  ActorError,
  type Actor,
  type ActorRole,
  type BlockedMembershipReason,
  type EntryChannel,
} from '../domain/actor.js';
import { openTenantScope } from './tenant-context.js';

export interface SessionIdentity {
  userId: string;
  activeOrganizationId: string | null;
  channel: EntryChannel;
}

export interface ActorPorts {
  readSession: (headers: Headers) => Promise<SessionIdentity | null>;
  isActiveUser: (userId: string) => Promise<boolean>;
  findActiveMembership: (
    userId: string,
    activeOrganizationId: string | null
  ) => Promise<{ organizationId: string; role: ActorRole; storeId: string | null } | null>;
  hasMembership: (userId: string) => Promise<boolean>;
  isOrganizationUsable: (userId: string) => Promise<boolean>;
}

export type HeadersSource = Headers | Promise<Headers>;

const ALLOWED_ROLES: readonly ActorRole[] = ['OWNER', 'ADMIN'];

export function buildActorResolver(ports: ActorPorts) {
  async function requireActiveSession(headers: HeadersSource): Promise<SessionIdentity> {
    const session = await ports.readSession(await headers);
    if (!session || !(await ports.isActiveUser(session.userId))) {
      throw new ActorError('UNAUTHENTICATED');
    }
    return session;
  }

  async function requireSessionUserId(headers: HeadersSource): Promise<string> {
    return (await requireActiveSession(headers)).userId;
  }

  async function requireOnboardingUser(headers: HeadersSource): Promise<{ userId: string; channel: EntryChannel }> {
    const { userId, channel } = await requireActiveSession(headers);
    if (await ports.hasMembership(userId)) throw new ActorError('FORBIDDEN');
    return { userId, channel };
  }

  async function blockedMembershipReason(headers: HeadersSource): Promise<BlockedMembershipReason> {
    const userId = await requireSessionUserId(headers);
    return (await ports.isOrganizationUsable(userId)) ? 'membresia-suspendida' : 'organizacion-desactivada';
  }

  async function getActor(headers: HeadersSource): Promise<Actor> {
    const tenant = openTenantScope();
    const { userId, activeOrganizationId, channel } = await requireActiveSession(headers);
    const actor = await actorOf(tenant, userId, activeOrganizationId);
    return { ...actor, channel: { kind: channel } };
  }

  async function getConnectionActor(identity: { userId: string; organizationId: string }): Promise<Actor> {
    const tenant = openTenantScope();
    if (!(await ports.isActiveUser(identity.userId))) throw new ActorError('UNAUTHENTICATED');
    return actorOf(tenant, identity.userId, identity.organizationId);
  }

  async function actorOf(
    tenant: { tenantId: string | null },
    userId: string,
    activeOrganizationId: string | null,
  ): Promise<Actor> {
    const membership = await ports.findActiveMembership(userId, activeOrganizationId);
    if (!membership || !ALLOWED_ROLES.includes(membership.role)) {
      throw new ActorError('FORBIDDEN');
    }

    tenant.tenantId = membership.organizationId;

    return {
      userId,
      organizationId: membership.organizationId,
      role: membership.role,
      storeId: membership.storeId,
    };
  }

  async function requireActor(headers: HeadersSource, options: { roles?: readonly ActorRole[] } = {}): Promise<Actor> {
    const actor = await getActor(headers);
    if (options.roles && !options.roles.includes(actor.role)) {
      throw new ActorError('FORBIDDEN');
    }
    return actor;
  }

  return { getActor, getConnectionActor, requireActor, requireSessionUserId, requireOnboardingUser, blockedMembershipReason };
}

export type ActorResolver = ReturnType<typeof buildActorResolver>;
