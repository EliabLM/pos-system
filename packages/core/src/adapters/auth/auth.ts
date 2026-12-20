import { betterAuth, type BetterAuthPlugin } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { MembershipStatus } from '../../generated/prisma/enums.js';
import type { EntryChannel } from '../../domain/actor.js';
import { auditSafely } from '../prisma/audit.js';
import { ALREADY_IN_ORGANIZATION_MESSAGE, INVALID_CREDENTIALS_MESSAGE } from '../../domain/auth-messages.js';
import { systemDb } from '../prisma/db.js';
import { withJsonListNulls } from './json-lists.js';
import { problemContentType, withMembershipRules } from './member-guard.js';
import { ACTIVE_MEMBERSHIP_ORDER, ACTIVE_MEMBERSHIP_WHERE } from '../prisma/membership-rules.js';
import { createOwnSeller, ensureOwnSellers } from '../prisma/own-seller.js';
import {
  assertAuthEnv,
  buildAuthOptions,
  secureCookiesFromEnv,
  type AuthSessionInfo,
  type FailedSignIn,
  type SignInDenial,
} from './options.js';

export interface AuthEntry<Plugins extends BetterAuthPlugin[]> {
  channel: EntryChannel;
  plugins: Plugins;
  cookiePrefix?: string;
  trustedOrigins?: string[];
  baseURL?: string;
  disabledPaths?: string[];
}

const DEFAULT_SIGN_IN_MAX_ATTEMPTS = 5;
const PASSWORD_CHANGE_PATH = '/change-password';

function signInMaxAttempts(): number {
  const value = Number(process.env.AUTH_SIGN_IN_MAX_ATTEMPTS);
  return Number.isInteger(value) && value > 0 ? value : DEFAULT_SIGN_IN_MAX_ATTEMPTS;
}

function signUpMaxAttempts(): number | undefined {
  const value = Number(process.env.AUTH_SIGN_IN_MAX_ATTEMPTS);
  return Number.isInteger(value) && value > 0 ? value : undefined;
}

export const SUSPENDED_MEMBERSHIP_MESSAGE =
  'Su acceso a la organización fue suspendido. Por favor contacte al propietario';

async function canSignIn(channel: EntryChannel, userId: string): Promise<SignInDenial | null> {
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
  await ensureOwnSellers(systemDb, userId, { kind: channel });
  return null;
}

async function activeOrganizationFor(userId: string): Promise<string | null> {
  const membership = await systemDb.membership.findFirst({
    where: { userId, ...ACTIVE_MEMBERSHIP_WHERE },
    orderBy: ACTIVE_MEMBERSHIP_ORDER,
    select: { organizationId: true },
  });
  return membership?.organizationId ?? null;
}

async function auditSession(channel: EntryChannel, event: 'auth.login' | 'auth.logout', session: AuthSessionInfo) {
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

async function organizationOfAttempt(userId: string): Promise<string | null> {
  const memberships = await systemDb.membership.findMany({
    where: { userId, deletedAt: null },
    orderBy: { createdAt: 'asc' },
    select: { organizationId: true, status: true },
  });
  const membership = memberships.find((m) => m.status === MembershipStatus.ACTIVE) ?? memberships[0];
  return membership?.organizationId ?? null;
}

async function recordFailedSignIn(channel: EntryChannel, attempt: FailedSignIn) {
  try {
    const user = await systemDb.user.findFirst({
      where: { email: attempt.email.trim().toLowerCase() },
      orderBy: [{ isDeleted: 'asc' }, { createdAt: 'desc' }],
      select: { id: true },
    });
    const organizationId = user ? await organizationOfAttempt(user.id) : null;
    await auditSafely(
      systemDb,
      { userId: user?.id ?? null, organizationId, channel: { kind: channel } },
      'auth.login_failed',
      {
        targetType: 'user',
        targetId: user?.id ?? null,
        newValues: { reason: user ? attempt.failure : 'UNKNOWN_USER' },
        ipAddress: attempt.ipAddress,
        userAgent: attempt.userAgent,
      },
    );
  } catch (error) {
    console.error('Error writing audit event auth.login_failed:', error);
  }
}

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

async function recordAcceptedInvitation(
  channel: EntryChannel,
  {
    memberId,
    invitationId,
    inviterId,
  }: {
    memberId: string;
    invitationId: string;
    inviterId: string;
  },
) {
  const accepted = await systemDb.$transaction(async (tx) => {
    const membership = await tx.membership.update({
      where: { id: memberId },
      data: {
        invitedBy: inviterId,
        acceptedAt: new Date(),
        status: MembershipStatus.ACTIVE,
      },
      select: { userId: true, organizationId: true, role: true, defaultStoreId: true },
    });
    const user = await tx.user.findUniqueOrThrow({
      where: { id: membership.userId },
      select: { name: true },
    });
    await createOwnSeller(tx, {
      organizationId: membership.organizationId,
      userId: membership.userId,
      name: user.name,
    });
    return membership;
  });
  await auditSafely(systemDb, { ...accepted, channel: { kind: channel } }, 'invitation.accepted', {
    targetType: 'invitation',
    targetId: invitationId,
    storeId: accepted.defaultStoreId,
    newValues: { role: accepted.role, storeId: accepted.defaultStoreId, invitedBy: inviterId },
  });
}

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
    database: prismaAdapter(withMembershipRules(withJsonListNulls(systemDb), systemDb), { provider: 'postgresql' }),
    secret: process.env.BETTER_AUTH_SECRET,
    baseURL: baseURL ?? process.env.BETTER_AUTH_URL,
    secureCookies: secureCookiesFromEnv(process.env.HTTPS_ENABLED),
    signInMaxAttempts: signInMaxAttempts(),
    signUpMaxAttempts: signUpMaxAttempts(),
    generateId: false,
    canSignIn: (userId) => canSignIn(channel, userId),
    activeOrganizationFor,
    canAcceptInvitation,
    onInvitationAccepted: (invitation) => recordAcceptedInvitation(channel, invitation),
    onSessionCreated: (session) => auditSession(channel, 'auth.login', session),
    onSignOut: (session) => auditSession(channel, 'auth.logout', session),
    onSignInFailed: (attempt) => recordFailedSignIn(channel, attempt),
  });

  const auth = betterAuth({
    ...options,
    advanced: { ...options.advanced, ...(cookiePrefix ? { cookiePrefix } : {}) },
    ...(trustedOrigins ? { trustedOrigins } : {}),
    disabledPaths: [PASSWORD_CHANGE_PATH, ...(disabledPaths ?? [])],
    plugins: [...options.plugins, problemContentType, ...plugins],
  });
  return Object.assign(auth, { entryChannel: channel });
}
