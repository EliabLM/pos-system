import type { PrismaClient } from '../../generated/prisma/client.js';
import { MembershipRole } from '../../generated/prisma/enums.js';
import type { Actor } from '../../domain/actor.js';
import { RuleError } from '../../domain/errors.js';
import { assertOwner } from '../../domain/owner-only.js';
import { audit, auditSafely } from './audit.js';
import { systemDb } from './db.js';
import { findAssignableStore, STORE_NOT_AVAILABLE_MESSAGE } from './stores.js';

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
  headers: Headers;
}

export interface Invitation {
  id: string;
  email: string;
  expiresAt: Date;
  store: { id: string; name: string } | null;
}

export const INVITATION_NOT_FOUND_MESSAGE = 'Invitación no encontrada';
export const ALREADY_MEMBER_MESSAGE = 'Ese correo ya pertenece a la organización';
export const DELETED_MEMBER_MESSAGE =
  'Ese correo es de un usuario que existe pero fue eliminado. Restáuralo desde Usuarios en lugar de invitarlo';
const INVITATION_LIMIT_MESSAGE = 'Se alcanzó el límite de invitaciones pendientes';

const pluginErrorCode = (error: unknown): string | undefined => {
  if (!error || typeof error !== 'object' || !('body' in error)) return undefined;
  const body = (error as { body?: unknown }).body;
  if (!body || typeof body !== 'object' || !('code' in body)) return undefined;
  const code = (body as { code?: unknown }).code;
  return typeof code === 'string' ? code : undefined;
};

type InvitationsDb = Pick<PrismaClient, 'store' | 'membership' | 'invitation' | 'auditLog' | '$transaction'>;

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

async function auditReplacedInvitations(db: InvitationsDb, actor: Actor, email: string, cancelledBefore: string[]) {
  const { organizationId } = actor;
  try {
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`invitation:${organizationId}:${email}`}, 0))`;
      const cancelled = await tx.invitation.findMany({
        where: { organizationId, email, status: 'canceled', id: { notIn: cancelledBefore } },
        select: { id: true, role: true, storeId: true },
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
      for (const { id, storeId, role } of cancelled.filter(({ id }) => !known.has(id))) {
        await audit(tx, actor, 'invitation.cancelled', {
          targetType: 'invitation',
          targetId: id,
          storeId,
          oldValues: { role, storeId },
        });
      }
    });
  } catch (error) {
    console.error('Error writing audit event invitation.cancelled:', error);
  }
}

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

export async function createInvitation(
  db: InvitationsDb,
  actor: Actor,
  { auth, headers }: InvitationSession,
  { email, storeId }: { email: string; storeId: string },
): Promise<Invitation> {
  assertOwner(actor);
  const store = await findAssignableStore(db, storeId, actor.organizationId);
  if (!store) throw new RuleError('INVALID', STORE_NOT_AVAILABLE_MESSAGE);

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
    await auditReplacedInvitations(db, actor, address, cancelledBefore.map(({ id }) => id));
  }

  await auditSafely(db, actor, 'invitation.created', {
    targetType: 'invitation',
    targetId: invitation.id,
    storeId: store.id,
    newValues: { role: MembershipRole.ADMIN, storeId: store.id },
  });

  return {
    id: invitation.id,
    email: invitation.email,
    expiresAt: invitation.expiresAt,
    store: { id: store.id, name: store.name },
  };
}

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

export async function cancelInvitation(
  db: Pick<PrismaClient, 'invitation' | 'auditLog'>,
  actor: Actor,
  { auth, headers }: InvitationSession,
  invitationId: string,
): Promise<void> {
  assertOwner(actor);
  const invitation = await db.invitation.findFirst({
    where: { id: invitationId, organizationId: actor.organizationId, status: 'pending' },
    select: { id: true, role: true, storeId: true },
  });
  if (!invitation) throw new RuleError('NOT_FOUND', INVITATION_NOT_FOUND_MESSAGE);

  await auth.api.cancelInvitation({ headers, body: { invitationId: invitation.id } });
  await auditSafely(db, actor, 'invitation.cancelled', {
    targetType: 'invitation',
    targetId: invitation.id,
    storeId: invitation.storeId,
    oldValues: { role: invitation.role, storeId: invitation.storeId },
  });
}

export interface InvitationLinkView {
  id: string;
  email: string;
  organizationName: string;
  storeName: string | null;
}

export const INVITATION_LINK_INVALID_MESSAGE = 'Esta invitación ya no es válida. Venció, fue revocada o ya se usó';

export async function findInvitationLinkView(id: string): Promise<InvitationLinkView> {
  const invitation = await systemDb.invitation.findFirst({
    where: {
      id,
      status: 'pending',
      expiresAt: { gt: new Date() },
      organization: { isActive: true, isDeleted: false },
    },
    select: {
      id: true,
      email: true,
      organization: { select: { name: true } },
      store: { select: { name: true, isActive: true, isDeleted: true } },
    },
  });
  if (!invitation) throw new RuleError('NOT_FOUND', INVITATION_LINK_INVALID_MESSAGE);
  const { store } = invitation;
  return {
    id: invitation.id,
    email: invitation.email,
    organizationName: invitation.organization.name,
    storeName: store && store.isActive && !store.isDeleted ? store.name : null,
  };
}
