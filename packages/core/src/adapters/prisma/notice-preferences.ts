import type { PrismaClient } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { RuleError } from '../../domain/errors.js';
import { assertOwner } from '../../domain/owner-only.js';
import { auditUpdated } from './bitacora.js';

export const NOTICE_PREFERENCE_NOT_FOUND_MESSAGE = 'No encontramos tu membresía en este negocio';

export interface NoticePreferences {
  dueNoticeEnabled: boolean;
  email: string;
}

type ReadDb = Pick<PrismaClient, 'membership'>;
type WriteDb = Pick<PrismaClient, '$transaction'>;

const membershipWhere = (actor: Actor) => ({
  userId: actor.userId,
  organizationId: actor.organizationId,
  deletedAt: null,
});

const notFound = () => new RuleError('NOT_FOUND', NOTICE_PREFERENCE_NOT_FOUND_MESSAGE);

export async function getNoticePreferences(db: ReadDb, actor: Actor): Promise<NoticePreferences> {
  assertOwner(actor);
  const row = await db.membership.findFirst({
    where: membershipWhere(actor),
    select: { dueNoticeEnabled: true, user: { select: { email: true } } },
  });
  if (!row) throw notFound();
  return { dueNoticeEnabled: row.dueNoticeEnabled, email: row.user.email };
}

export async function setDueNoticeEnabled(db: WriteDb, actor: Actor, enabled: boolean): Promise<NoticePreferences> {
  assertOwner(actor);
  return db.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT id::text AS id FROM memberships
      WHERE user_id = ${actor.userId}::uuid AND organization_id = ${actor.organizationId}::uuid AND deleted_at IS NULL
      FOR NO KEY UPDATE`;
    const id = locked[0]?.id;
    if (!id) throw notFound();
    const before = await tx.membership.findUniqueOrThrow({
      where: { id },
      select: { dueNoticeEnabled: true, user: { select: { email: true } } },
    });
    if (before.dueNoticeEnabled !== enabled) {
      await tx.membership.update({ where: { id }, data: { dueNoticeEnabled: enabled } });
      await auditUpdated(
        tx,
        actor,
        'notice_preference.updated',
        { targetType: 'membership', targetId: id },
        { dueNoticeEnabled: before.dueNoticeEnabled },
        { dueNoticeEnabled: enabled },
      );
    }
    return { dueNoticeEnabled: enabled, email: before.user.email };
  });
}
