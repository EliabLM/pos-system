import type { PrismaClient } from '../../generated/prisma/client.js';
import { MembershipRole } from '../../generated/prisma/enums.js';
import type { Actor } from '../../domain/actor.js';
import { RuleError } from '../../domain/errors.js';
import { assertOwner } from '../../domain/owner-only.js';
import { audit, auditSafely } from './audit.js';
import { findAssignableStore, STORE_NOT_AVAILABLE_MESSAGE } from './stores.js';

/**
 * Invitations (#356), shared by the web and the API (ADR 0002). Administrators
 * join only by invitation of the OWNER (#20): Better Auth's organization plugin
 * stores it and, on accept, creates the membership (see `adapters/auth/auth.ts`,
 * which copies the store and creates the member's own seller). Rules:
 * - only the OWNER invites, lists and cancels, and only in their organization;
 * - the role is always ADMIN and the store is required: active, not deleted and
 *   of the organization (#89, #93);
 * - inviting an e-mail again cancels its pending invitation, and the audit
 *   trail says so (#402);
 * - the id is the secret of the link `/invitacion/<id>` (there is no e-mail
 *   service): only the OWNER reads it and it is never logged.
 */

/**
 * What the use cases need of the entry's Better Auth instance. It runs as the
 * session in `headers`, which must be the one the actor came from.
 */
export interface InvitationAuth {
  api: {
    createInvitation(input: {
      headers: Headers;
      body: { email: string; role: 'ADMIN'; organizationId: string; storeId: string };
    }): Promise<{ id: string; email: string; expiresAt: Date }>;
    cancelInvitation(input: { headers: Headers; body: { invitationId: string } }): Promise<unknown>;
  };
}

export interface InvitationSession {
  auth: InvitationAuth;
  /** Headers of the request, with the OWNER's session. */
  headers: Headers;
}

export interface Invitation {
  id: string;
  email: string;
  expiresAt: Date;
  /** Store the invited administrator will operate (#89); null for older invitations. */
  store: { id: string; name: string } | null;
}

export const INVITATION_NOT_FOUND_MESSAGE = 'Invitación no encontrada';
export const ALREADY_MEMBER_MESSAGE = 'Ese correo ya pertenece a la organización';
export const DELETED_MEMBER_MESSAGE =
  'Ese correo es de un usuario que existe pero fue eliminado. Restáuralo desde Usuarios en lugar de invitarlo';
const INVITATION_LIMIT_MESSAGE = 'Se alcanzó el límite de invitaciones pendientes';

/** The code of an error of the plugin (`APIError`). */
const pluginErrorCode = (error: unknown): string | undefined => {
  if (!error || typeof error !== 'object' || !('body' in error)) return undefined;
  const body = (error as { body?: unknown }).body;
  if (!body || typeof body !== 'object' || !('code' in body)) return undefined;
  const code = (body as { code?: unknown }).code;
  return typeof code === 'string' ? code : undefined;
};

type InvitationsDb = Pick<PrismaClient, 'store' | 'membership' | 'invitation' | 'auditLog' | '$transaction'>;

/**
 * Only the last invitation of an e-mail stays pending. The plugin cancels the
 * one it finds before creating, so invitations made at the same time would all
 * survive. Nothing newer than the newest seen is touched: the last request to
 * get here leaves exactly one.
 */
async function cancelOlderInvitations(db: Pick<PrismaClient, 'invitation'>, actor: Actor, email: string) {
  const pending = { organizationId: actor.organizationId, email, status: 'pending' };
  const newest = await db.invitation.findFirst({
    where: pending,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: { id: true, createdAt: true },
  });
  if (!newest) return;
  await db.invitation.updateMany({
    where: {
      ...pending,
      OR: [{ createdAt: { lt: newest.createdAt } }, { createdAt: newest.createdAt, id: { lt: newest.id } }],
    },
    data: { status: 'canceled' },
  });
}

/**
 * Audits the invitations that inviting an e-mail again cancelled (#402): neither
 * the plugin nor `cancelOlderInvitations` leaves a trace. They are the cancelled
 * ones that were not so before. The lock keeps two requests at once from
 * recording the same one twice.
 */
async function auditReplacedInvitations(db: InvitationsDb, actor: Actor, email: string, cancelledBefore: string[]) {
  const { organizationId } = actor;
  try {
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`invitation:${organizationId}:${email}`}, 0))`;
      const cancelled = await tx.invitation.findMany({
        where: { organizationId, email, status: 'canceled', id: { notIn: cancelledBefore } },
        select: { id: true, email: true, role: true, storeId: true },
      });
      const audited = await tx.auditLog.findMany({
        where: {
          organizationId,
          targetId: { in: cancelled.map(({ id }) => id) },
          metadata: { path: ['event'], equals: 'invitation.cancelled' },
        },
        select: { targetId: true },
      });
      const known = new Set(audited.map(({ targetId }) => targetId));
      for (const { id, storeId, ...invitation } of cancelled.filter(({ id }) => !known.has(id))) {
        await audit(tx, actor, 'invitation.cancelled', {
          targetType: 'invitation',
          targetId: id,
          storeId,
          oldValues: { email: invitation.email, role: invitation.role },
        });
      }
    });
  } catch (error) {
    // Like `auditSafely`: the invitation already happened.
    console.error('Error writing audit event invitation.cancelled:', error);
  }
}

/**
 * The plugin does not know the soft delete: a deleted membership still counts
 * as "already a member". The OWNER is told to restore it instead.
 */
async function ruleOfPluginError(db: InvitationsDb, actor: Actor, email: string, error: unknown): Promise<unknown> {
  switch (pluginErrorCode(error)) {
    case 'USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION': {
      const alive = await db.membership.findFirst({
        where: { organizationId: actor.organizationId, deletedAt: null, user: { email, isDeleted: false } },
        select: { id: true },
      });
      return new RuleError('CONFLICT', alive ? ALREADY_MEMBER_MESSAGE : DELETED_MEMBER_MESSAGE);
    }
    case 'INVITATION_LIMIT_REACHED':
      return new RuleError('CONFLICT', INVITATION_LIMIT_MESSAGE);
    default:
      return error;
  }
}

/** Invites an e-mail to the actor's organization as ADMIN of one of its stores. */
export async function createInvitation(
  db: InvitationsDb,
  actor: Actor,
  { auth, headers }: InvitationSession,
  { email, storeId }: { email: string; storeId: string },
): Promise<Invitation> {
  assertOwner(actor);
  const store = await findAssignableStore(db, storeId, actor.organizationId);
  if (!store) throw new RuleError('INVALID', STORE_NOT_AVAILABLE_MESSAGE);

  // The plugin stores the e-mail in lower case.
  const address = email.toLowerCase();
  const cancelledBefore = await db.invitation.findMany({
    where: { organizationId: actor.organizationId, email: address, status: 'canceled' },
    select: { id: true },
  });
  let invitation;
  try {
    invitation = await auth.api
      .createInvitation({
        headers,
        body: { email, role: MembershipRole.ADMIN, organizationId: actor.organizationId, storeId: store.id },
      })
      .catch(async (error: unknown) => {
        throw await ruleOfPluginError(db, actor, email, error);
      });
    await cancelOlderInvitations(db, actor, invitation.email);
  } finally {
    // Also when it fails: the plugin cancels the old one before creating.
    await auditReplacedInvitations(db, actor, address, cancelledBefore.map(({ id }) => id));
  }

  await auditSafely(db, actor, 'invitation.created', {
    targetType: 'invitation',
    targetId: invitation.id,
    storeId: store.id,
    newValues: { email: invitation.email, role: MembershipRole.ADMIN },
  });

  return {
    id: invitation.id,
    email: invitation.email,
    expiresAt: invitation.expiresAt,
    store: { id: store.id, name: store.name },
  };
}

/**
 * The pending, unexpired invitations of the organization, newest first. Not
 * paginated: the plugin allows 100 pending ones, and a cursor would put the id,
 * the secret of the link, in a URL that is logged.
 */
export async function findPendingInvitations(
  db: Pick<PrismaClient, 'invitation'>,
  actor: Actor,
): Promise<Invitation[]> {
  assertOwner(actor);
  return db.invitation.findMany({
    where: { organizationId: actor.organizationId, status: 'pending', expiresAt: { gt: new Date() } },
    select: { id: true, email: true, expiresAt: true, store: { select: { id: true, name: true } } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });
}

/** Revokes a pending invitation of the actor's organization: its link stops working. */
export async function cancelInvitation(
  db: Pick<PrismaClient, 'invitation' | 'auditLog'>,
  actor: Actor,
  { auth, headers }: InvitationSession,
  invitationId: string,
): Promise<void> {
  assertOwner(actor);
  const invitation = await db.invitation.findFirst({
    where: { id: invitationId, organizationId: actor.organizationId, status: 'pending' },
    select: { id: true, email: true, role: true, storeId: true },
  });
  if (!invitation) throw new RuleError('NOT_FOUND', INVITATION_NOT_FOUND_MESSAGE);

  await auth.api.cancelInvitation({ headers, body: { invitationId: invitation.id } });
  await auditSafely(db, actor, 'invitation.cancelled', {
    targetType: 'invitation',
    targetId: invitation.id,
    storeId: invitation.storeId,
    oldValues: { email: invitation.email, role: invitation.role },
  });
}
