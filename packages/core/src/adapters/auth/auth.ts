import { betterAuth, type BetterAuthPlugin } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { MembershipStatus } from '../../generated/prisma/enums.js';
import type { EntryChannel } from '../../domain/actor.js';
import { auditSafely } from '../prisma/audit.js';
import { ALREADY_IN_ORGANIZATION_MESSAGE, INVALID_CREDENTIALS_MESSAGE } from '../../domain/auth-messages.js';
import { systemDb } from '../prisma/db.js';
import { withJsonListNulls } from './json-lists.js';
import { problemContentType, withoutRemovedMembers } from './member-guard.js';
import { ACTIVE_MEMBERSHIP_ORDER, ACTIVE_MEMBERSHIP_WHERE } from '../prisma/membership-rules.js';
import { createOwnSeller, ensureOwnSellers } from '../prisma/own-seller.js';
import {
  assertAuthEnv,
  buildAuthOptions,
  secureCookiesFromEnv,
  type AuthSessionInfo,
  type SignInDenial,
} from './options.js';

/**
 * Better Auth over the app database (users, sessions, accounts), with access to
 * every organization (it runs before the tenant is known, #26). Server only.
 * Each entry builds its instance with createAuth() and serves /api/auth/*.
 *
 * Env: BETTER_AUTH_SECRET and BETTER_AUTH_URL (both required in production:
 * createAuth() throws without them), HTTPS_ENABLED ('true'/'false' overrides the
 * Secure cookie; unset = Better Auth decides) and, only for E2E runs,
 * AUTH_SIGN_IN_MAX_ATTEMPTS (default 5 sign-ins per minute and IP; when set it
 * also lifts the sign-up limit).
 */

/** What changes from one entry to the other. Everything else is shared. */
export interface AuthEntry<Plugins extends BetterAuthPlugin[]> {
  /** What the audit trail records for the actions of its sessions (#358). */
  channel: EntryChannel;
  /** Plugins only that entry needs (the web adds nextCookies, which must stay last). */
  plugins: Plugins;
  /** Name of the session cookie. Omitted = the web's (`better-auth`). */
  cookiePrefix?: string;
  /** Origins trusted besides BETTER_AUTH_URL, such as the scheme of the mobile app. */
  trustedOrigins?: string[];
  /** Public origin of the entry. Omitted = BETTER_AUTH_URL (tests of the API pass the port they listen on). */
  baseURL?: string;
  /** Endpoints of the plugins that the entry does not serve over HTTP (404). */
  disabledPaths?: string[];
}

const DEFAULT_SIGN_IN_MAX_ATTEMPTS = 5;

function signInMaxAttempts(): number {
  const value = Number(process.env.AUTH_SIGN_IN_MAX_ATTEMPTS);
  return Number.isInteger(value) && value > 0 ? value : DEFAULT_SIGN_IN_MAX_ATTEMPTS;
}

/**
 * Sign-up shares the E2E knob: Better Auth limits it to 3 per 10 s and IP, and
 * the P0 suite registers users from one IP, so two sign-ups close together
 * answer 429 ("Demasiados intentos") at random. Only when the knob is set.
 */
function signUpMaxAttempts(): number | undefined {
  const value = Number(process.env.AUTH_SIGN_IN_MAX_ATTEMPTS);
  return Number.isInteger(value) && value > 0 ? value : undefined;
}

/** A member whose access the OWNER suspended (membership not ACTIVE). */
export const SUSPENDED_MEMBERSHIP_MESSAGE =
  'Su acceso a la organización fue suspendido. Por favor contacte al propietario';

/**
 * Same rules the custom login applied after checking the password: deleted
 * user = invalid credentials; inactive user, suspended membership,
 * organization or store = its own message (only shown to whoever knows the
 * password). A user without any membership signs in (onboarding or an
 * invitation follow).
 */
async function canSignIn(userId: string): Promise<SignInDenial | null> {
  const user = await systemDb.user.findUnique({
    where: { id: userId },
    select: {
      isActive: true,
      isDeleted: true,
      memberships: {
        where: { deletedAt: null },
        orderBy: { createdAt: 'asc' },
        select: {
          status: true,
          organization: { select: { isActive: true } },
          defaultStore: { select: { isActive: true } },
        },
      },
    },
  });
  if (!user || user.isDeleted) return { status: 'UNAUTHORIZED', message: INVALID_CREDENTIALS_MESSAGE };
  if (!user.isActive) {
    return { status: 'FORBIDDEN', message: 'Su cuenta ha sido desactivada. Por favor contacte a soporte' };
  }
  // The ACTIVE membership decides; otherwise the oldest one (suspended).
  const membership =
    user.memberships.find((m) => m.status === MembershipStatus.ACTIVE) ?? user.memberships[0];
  if (membership && !membership.organization.isActive) {
    return { status: 'FORBIDDEN', message: 'Su organización ha sido desactivada. Por favor contacte a soporte' };
  }
  if (membership && membership.status !== MembershipStatus.ACTIVE) {
    return { status: 'FORBIDDEN', message: SUSPENDED_MEMBERSHIP_MESSAGE };
  }
  if (membership?.defaultStore && !membership.defaultStore.isActive) {
    return { status: 'FORBIDDEN', message: 'Su tienda ha sido desactivada. Por favor contacte al propietario' };
  }
  // #87: repair a usable member left without its own seller (e.g. the
  // invitation hook failed after Better Auth had already created the membership).
  await ensureOwnSellers(systemDb, userId);
  return null;
}

/** A new session starts in the oldest ACTIVE membership (same rule as getActor()). */
async function activeOrganizationFor(userId: string): Promise<string | null> {
  const membership = await systemDb.membership.findFirst({
    where: { userId, ...ACTIVE_MEMBERSHIP_WHERE },
    orderBy: ACTIVE_MEMBERSHIP_ORDER,
    select: { organizationId: true },
  });
  return membership?.organizationId ?? null;
}

/** Sign-in and sign-out in the audit trail (#27), under the session's organization. */
async function auditSession(channel: EntryChannel, event: 'auth.login' | 'auth.logout', session: AuthSessionInfo) {
  // Sessions created before #20 have no active organization.
  const organizationId =
    typeof session.activeOrganizationId === 'string'
      ? session.activeOrganizationId
      : await activeOrganizationFor(session.userId).catch(() => null);
  await auditSafely(systemDb, { userId: session.userId, organizationId, channel: { kind: channel } }, event, {
    targetType: 'session',
    targetId: session.id,
    ipAddress: session.ipAddress || null,
    userAgent: session.userAgent || null,
  });
}

/**
 * One organization per user (the UI has no organization switcher, #20): an
 * invitation is only accepted by a user without any membership. The
 * organization must be active.
 */
async function canAcceptInvitation({
  userId,
  organizationId,
}: {
  userId: string;
  organizationId: string;
}): Promise<SignInDenial | null> {
  const [membership, organization] = await Promise.all([
    systemDb.membership.findFirst({ where: { userId, deletedAt: null }, select: { id: true } }),
    systemDb.organization.findFirst({ where: { id: organizationId, isDeleted: false, isActive: true }, select: { id: true } }),
  ]);
  if (membership) return { status: 'FORBIDDEN', message: ALREADY_IN_ORGANIZATION_MESSAGE };
  if (!organization) return { status: 'FORBIDDEN', message: 'La organización de esta invitación está desactivada' };
  return null;
}

/**
 * The plugin creates the membership; the app records who invited and when,
 * copies the store the OWNER chose (#89) and creates the member's own seller
 * (#75), so the quick sale can default to it.
 */
async function recordAcceptedInvitation(
  channel: EntryChannel,
  {
    memberId,
    invitationId,
    inviterId,
    storeId,
  }: {
    memberId: string;
    invitationId: string;
    inviterId: string;
    storeId: string | null;
  },
) {
  const accepted = await systemDb.$transaction(async (tx) => {
    const current = await tx.membership.findUniqueOrThrow({
      where: { id: memberId },
      select: { userId: true, organizationId: true, defaultStoreId: true },
    });
    // Never overwrite an assignment the membership already has (e.g. a restored
    // member): the invitation only fills an empty one. A store deactivated or
    // deleted between the invitation and the acceptance is not assigned.
    const store =
      storeId && current.defaultStoreId === null
        ? await tx.store.findFirst({
            where: {
              id: storeId,
              organizationId: current.organizationId,
              isActive: true,
              isDeleted: false,
            },
            select: { id: true },
          })
        : null;
    const membership = await tx.membership.update({
      where: { id: memberId },
      data: {
        invitedBy: inviterId,
        acceptedAt: new Date(),
        status: MembershipStatus.ACTIVE,
        ...(store ? { defaultStoreId: store.id } : {}),
      },
      select: { userId: true, organizationId: true, role: true, defaultStoreId: true },
    });
    const user = await tx.user.findUniqueOrThrow({
      where: { id: membership.userId },
      select: { name: true, email: true },
    });
    await createOwnSeller(tx, {
      organizationId: membership.organizationId,
      userId: membership.userId,
      name: user.name,
    });
    return { ...membership, email: user.email };
  });
  await auditSafely(systemDb, { ...accepted, channel: { kind: channel } }, 'invitation.accepted', {
    targetType: 'invitation',
    targetId: invitationId,
    storeId: accepted.defaultStoreId,
    newValues: { email: accepted.email, role: accepted.role, invitedBy: inviterId },
  });
}

/** The Better Auth instance of an entry. */
export function createAuth<Plugins extends BetterAuthPlugin[]>({
  channel,
  plugins,
  cookiePrefix,
  trustedOrigins,
  baseURL,
  disabledPaths,
}: AuthEntry<Plugins>) {
  assertAuthEnv(process.env);

  const options = buildAuthOptions({
    database: prismaAdapter(withoutRemovedMembers(withJsonListNulls(systemDb)), { provider: 'postgresql' }),
    secret: process.env.BETTER_AUTH_SECRET,
    // Outside production it may be missing: Better Auth infers it per request.
    baseURL: baseURL ?? process.env.BETTER_AUTH_URL,
    secureCookies: secureCookiesFromEnv(process.env.HTTPS_ENABLED),
    signInMaxAttempts: signInMaxAttempts(),
    signUpMaxAttempts: signUpMaxAttempts(),
    generateId: false,
    canSignIn,
    activeOrganizationFor,
    canAcceptInvitation,
    onInvitationAccepted: (invitation) => recordAcceptedInvitation(channel, invitation),
    onSessionCreated: (session) => auditSession(channel, 'auth.login', session),
    onSignOut: (session) => auditSession(channel, 'auth.logout', session),
  });

  const auth = betterAuth({
    ...options,
    advanced: { ...options.advanced, ...(cookiePrefix ? { cookiePrefix } : {}) },
    ...(trustedOrigins ? { trustedOrigins } : {}),
    ...(disabledPaths ? { disabledPaths } : {}),
    plugins: [...options.plugins, problemContentType, ...plugins],
  });
  // The actor resolver reads it, so an entry names itself only once.
  return Object.assign(auth, { entryChannel: channel });
}
