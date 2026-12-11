import {
  ActorError,
  type Actor,
  type ActorRole,
  type BlockedMembershipReason,
  type EntryChannel,
} from '../domain/actor.js';
import { openTenantScope } from './tenant-context.js';

/**
 * ============================================
 * ACTOR — single source of identity for server code
 * ============================================
 *
 * Every entry (server actions, HTTP API) derives `userId`, `organizationId`,
 * `role` and `storeId` from here, with the headers of its own request, and NEVER
 * from parameters, other headers or the client store.
 */

export interface SessionIdentity {
  userId: string;
  /** Organization plugin (#20): the organization the session works in. */
  activeOrganizationId: string | null;
}

export interface ActorPorts {
  /** The entry the sessions come from; absent only without an audit trail to tell apart (tests). */
  channel?: EntryChannel | undefined;
  /** Session of the request, or null (missing, expired, signed out or revoked). */
  readSession: (headers: Headers) => Promise<SessionIdentity | null>;
  /** The user exists, is active and is not deleted. */
  isActiveUser: (userId: string) => Promise<boolean>;
  /**
   * ACTIVE membership of an active organization: the one in
   * `activeOrganizationId`, or the oldest when the session has none.
   */
  findActiveMembership: (
    userId: string,
    activeOrganizationId: string | null
  ) => Promise<{ organizationId: string; role: ActorRole; storeId: string | null } | null>;
  /** Any non-deleted membership, whatever its status or organization. */
  hasMembership: (userId: string) => Promise<boolean>;
  /** The organization of its oldest membership is active and not deleted. */
  isOrganizationUsable: (userId: string) => Promise<boolean>;
}

/**
 * Headers of the current request. A promise is accepted because the tenant scope
 * must open before the first `await`: an entry that awaited its headers first
 * would leave its own queries without organization (see openTenantScope).
 */
export type HeadersSource = Headers | Promise<Headers>;

const ALLOWED_ROLES: readonly ActorRole[] = ['OWNER', 'ADMIN'];

export function buildActorResolver(ports: ActorPorts) {
  /** Session of an authenticated, active and non-deleted user, or UNAUTHENTICATED. */
  async function requireActiveSession(headers: HeadersSource): Promise<SessionIdentity> {
    const session = await ports.readSession(await headers);
    if (!session || !(await ports.isActiveUser(session.userId))) {
      throw new ActorError('UNAUTHENTICATED');
    }
    return session;
  }

  /**
   * Session user WITHOUT tenancy. Only for flows that run before the user has a
   * membership (session refresh). Never use it to authorize tenant data.
   * Throws UNAUTHENTICATED.
   */
  async function requireSessionUserId(headers: HeadersSource): Promise<string> {
    return (await requireActiveSession(headers)).userId;
  }

  /**
   * Onboarding: the authenticated user that has NO membership yet and may
   * therefore create its own organization. Any non-deleted membership counts,
   * also one in a deactivated organization or not ACTIVE: that user gets
   * FORBIDDEN (it cannot create or join another organization here).
   */
  async function requireOnboardingUser(headers: HeadersSource): Promise<{ userId: string }> {
    const userId = await requireSessionUserId(headers);
    if (await ports.hasMembership(userId)) throw new ActorError('FORBIDDEN');
    return { userId };
  }

  /**
   * Why a signed-in user with a membership has no actor: its organization is
   * deactivated, or the OWNER suspended its membership (status not ACTIVE) in an
   * active organization. Throws UNAUTHENTICATED without a session.
   */
  async function blockedMembershipReason(headers: HeadersSource): Promise<BlockedMembershipReason> {
    const userId = await requireSessionUserId(headers);
    return (await ports.isOrganizationUsable(userId)) ? 'membresia-suspendida' : 'organizacion-desactivada';
  }

  /**
   * Returns the authenticated actor or throws `ActorError`:
   * - UNAUTHENTICATED (401): no cookie, invalid/revoked session, inactive or deleted user.
   * - FORBIDDEN (403): no active membership in the session's active organization
   *   (or, without one, in any active organization), or unknown role.
   */
  async function getActor(headers: HeadersSource): Promise<Actor> {
    // Before any await, so the scope reaches the caller (see openTenantScope).
    const tenant = openTenantScope();
    const { userId, activeOrganizationId } = await requireActiveSession(headers);
    const actor = await actorOf(tenant, userId, activeOrganizationId);
    return ports.channel ? { ...actor, channel: { kind: ports.channel } } : actor;
  }

  /**
   * The actor of an assistant connection (#332): the person and the
   * organization an access token names, never what the assistant sends. Same
   * rules as `getActor()`: an inactive user is UNAUTHENTICATED; without an
   * ACTIVE membership in exactly that organization, FORBIDDEN. Role and store
   * come from the membership now, so a change applies on the next call.
   */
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
    // No membership = no role at all (onboarding only, see requireOnboardingUser).
    const membership = await ports.findActiveMembership(userId, activeOrganizationId);
    if (!membership || !ALLOWED_ROLES.includes(membership.role)) {
      throw new ActorError('FORBIDDEN');
    }

    // Every query the caller makes from here on sees only this organization (#26).
    tenant.tenantId = membership.organizationId;

    return {
      userId,
      organizationId: membership.organizationId,
      role: membership.role,
      storeId: membership.storeId,
    };
  }

  /** `getActor()` plus a role check. Without `roles`, any member (OWNER or ADMIN) passes. */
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
