import type { NoticeKind, Prisma, PrismaClient } from '../../generated/prisma/client.js';
import { dueNoticeOf, type DueNotice } from '../../domain/due-notice.js';
import { loadPayableDebts } from './accounts-payable.js';
import { ACTIVE_MEMBERSHIP_WHERE } from './membership-rules.js';

export const NOTICE_DELIVERY_LEASE_MS = 5 * 60 * 1000;

export const DUE_NOTICE_RECIPIENT_WHERE = {
  role: 'OWNER',
  ...ACTIVE_MEMBERSHIP_WHERE,
  user: { isActive: true, isDeleted: false, emailVerified: true },
} satisfies Prisma.MembershipWhereInput;

export interface DueNoticeRecipient {
  userId: string;
  name: string;
  email: string;
}

export interface OrganizationDueNotice {
  organization: { id: string; name: string };
  recipients: DueNoticeRecipient[];
  notice: DueNotice;
}

export async function listDueNoticeOrganizations(db: Pick<PrismaClient, 'organization'>): Promise<string[]> {
  const organizations = await db.organization.findMany({
    where: { isActive: true, isDeleted: false, memberships: { some: DUE_NOTICE_RECIPIENT_WHERE } },
    select: { id: true },
    orderBy: { id: 'asc' },
  });
  return organizations.map(({ id }) => id);
}

export async function loadOrganizationDueNotice(
  db: Pick<PrismaClient, 'organization' | 'membership' | 'purchase'>,
  organizationId: string,
  now: Date,
): Promise<OrganizationDueNotice | null> {
  const organization = await db.organization.findFirst({
    where: { id: organizationId, isActive: true, isDeleted: false },
    select: { id: true, name: true },
  });
  if (!organization) return null;
  const memberships = await db.membership.findMany({
    where: { organizationId, ...DUE_NOTICE_RECIPIENT_WHERE },
    select: { user: { select: { id: true, name: true, email: true } } },
    orderBy: { userId: 'asc' },
  });
  if (memberships.length === 0) return null;
  const loaded = await loadPayableDebts(db, organizationId, now);
  const notice = dueNoticeOf(
    loaded.map(({ purchase, debt }) => ({ ...debt, purchaseNumber: purchase.purchaseNumber, kind: purchase.kind })),
    now,
  );
  if (!notice) return null;
  return {
    organization,
    recipients: memberships.map(({ user }) => ({ userId: user.id, name: user.name, email: user.email })),
    notice,
  };
}

export interface NoticeDeliveryKey {
  organizationId: string;
  userId: string;
  day: string;
  kind: NoticeKind;
}

export interface NoticeDeliveryClaim {
  id: string;
  attempt: number;
}

type DeliveryDb = Pick<PrismaClient, 'noticeDelivery'>;

const asDay = (day: string) => new Date(`${day}T00:00:00.000Z`);

export async function claimNoticeDelivery(
  db: DeliveryDb,
  key: NoticeDeliveryKey,
  now: Date,
): Promise<NoticeDeliveryClaim | null> {
  const identity = { organizationId: key.organizationId, userId: key.userId, day: asDay(key.day), kind: key.kind };
  await db.noticeDelivery.createMany({ data: [identity], skipDuplicates: true });
  const { count } = await db.noticeDelivery.updateMany({
    where: {
      ...identity,
      OR: [{ status: { in: ['PENDING', 'FAILED'] } }, { status: 'SENDING', lockedUntil: { lt: now } }],
    },
    data: { status: 'SENDING', attempts: { increment: 1 }, lockedUntil: new Date(now.getTime() + NOTICE_DELIVERY_LEASE_MS) },
  });
  if (count === 0) return null;
  const row = await db.noticeDelivery.findUniqueOrThrow({
    where: { organizationId_userId_day_kind: identity },
    select: { id: true, attempts: true },
  });
  return { id: row.id, attempt: row.attempts };
}

export async function markNoticeDeliverySent(
  db: DeliveryDb,
  claim: NoticeDeliveryClaim,
  providerId: string,
  now: Date,
): Promise<void> {
  await db.noticeDelivery.updateMany({
    where: { id: claim.id, status: 'SENDING', attempts: claim.attempt },
    data: { status: 'SENT', providerId, sentAt: now, lockedUntil: null },
  });
}

export async function markNoticeDeliveryFailed(db: DeliveryDb, claim: NoticeDeliveryClaim): Promise<void> {
  await db.noticeDelivery.updateMany({
    where: { id: claim.id, status: 'SENDING', attempts: claim.attempt },
    data: { status: 'FAILED', lockedUntil: null },
  });
}
