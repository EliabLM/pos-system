import type { NoticeKind, Prisma, PrismaClient } from '../../generated/prisma/client.js';
import { businessDayKey } from '../../domain/business-day.js';
import { dueNoticeOf, isFirstMorningAfter, type DueNotice } from '../../domain/due-notice.js';
import { REQUESTED_NONCE_PREFIX } from '../auth/email-confirmation.js';
import { loadPayableDebts } from './accounts-payable.js';
import { loadDueLoans } from './loans.js';
import { loadDueReceivables } from './accounts-receivable.js';
import { ACTIVE_MEMBERSHIP_WHERE } from './membership-rules.js';

export const NOTICE_DELIVERY_LEASE_MS = 5 * 60 * 1000;

export const DUE_NOTICE_OWNER_WHERE = {
  role: 'OWNER',
  dueNoticeEnabled: true,
  ...ACTIVE_MEMBERSHIP_WHERE,
  user: { isActive: true, isDeleted: false, emailStoppedAt: null },
} satisfies Prisma.MembershipWhereInput;

export interface DueNoticeRecipient {
  userId: string;
  name: string;
  email: string;
}

export type OwnerNotice =
  | { kind: 'DUE_NOTICE'; recipient: DueNoticeRecipient; notice: DueNotice; hasOverdue: boolean }
  | { kind: 'EMAIL_CONFIRMATION'; recipient: DueNoticeRecipient; hasOverdue: boolean };

export interface OrganizationNotices {
  organization: { id: string; name: string };
  day: string;
  notices: OwnerNotice[];
}

export async function listDueNoticeOrganizations(db: Pick<PrismaClient, 'organization'>): Promise<string[]> {
  const organizations = await db.organization.findMany({
    where: { isActive: true, isDeleted: false, memberships: { some: DUE_NOTICE_OWNER_WHERE } },
    select: { id: true },
    orderBy: { id: 'asc' },
  });
  return organizations.map(({ id }) => id);
}

const hasOverdue = (notice: DueNotice) =>
  notice.overdue.count > 0 || (notice.loans?.overdue.count ?? 0) > 0 || (notice.receivables?.overdue.customers ?? 0) > 0;

const CONFIRMATION_PREFIX = 'email-confirmation:';

const asDay = (day: string) => new Date(`${day}T00:00:00.000Z`);

async function askedBefore(
  db: Pick<PrismaClient, 'noticeDelivery' | 'verification'>,
  organizationId: string,
  userIds: string[],
  day: string,
): Promise<Set<string>> {
  if (userIds.length === 0) return new Set();
  const [rows, pending] = await Promise.all([
    db.noticeDelivery.findMany({
      where: { organizationId, userId: { in: userIds }, kind: 'EMAIL_CONFIRMATION' },
      select: { userId: true, status: true, day: true },
    }),
    db.verification.findMany({
      where: { identifier: { in: userIds.map((id) => `${CONFIRMATION_PREFIX}${id}`) } },
      select: { identifier: true, value: true },
    }),
  ]);
  const asked = rows.filter((row) => row.status === 'SENT' && row.day < asDay(day)).map((row) => row.userId);
  const requested = pending
    .filter((row) => row.value?.startsWith(REQUESTED_NONCE_PREFIX))
    .map((row) => row.identifier.slice(CONFIRMATION_PREFIX.length));
  return new Set([...asked, ...requested]);
}

export async function loadOrganizationNotices(
  db: Pick<PrismaClient, 'organization' | 'membership' | 'purchase' | 'loan' | 'sale' | 'customerOpeningBalance' | 'noticeDelivery' | 'verification'>,
  organizationId: string,
  now: Date,
): Promise<OrganizationNotices | null> {
  const organization = await db.organization.findFirst({
    where: { id: organizationId, isActive: true, isDeleted: false },
    select: { id: true, name: true },
  });
  if (!organization) return null;
  const memberships = await db.membership.findMany({
    where: { organizationId, ...DUE_NOTICE_OWNER_WHERE },
    select: { user: { select: { id: true, name: true, email: true, emailVerified: true, emailVerifiedAt: true } } },
    orderBy: { userId: 'asc' },
  });
  if (memberships.length === 0) return null;
  const loaded = await loadPayableDebts(db, organizationId, now);
  const debts = loaded.map(({ purchase, debt }) => ({ ...debt, purchaseNumber: purchase.purchaseNumber, kind: purchase.kind }));
  const loans = await loadDueLoans(db, organizationId, now);
  const receivables = await loadDueReceivables(db, organizationId, now);
  const day = businessDayKey(now);
  const usual = dueNoticeOf(debts, now, { loans, receivables });
  const unconfirmed = memberships.filter(({ user }) => !user.emailVerified).map(({ user }) => user.id);
  const alreadyAsked = usual ? await askedBefore(db, organizationId, unconfirmed, day) : new Set<string>();

  const notices = memberships.flatMap(({ user }): OwnerNotice[] => {
    const recipient = { userId: user.id, name: user.name, email: user.email };
    if (!user.emailVerified) {
      return usual && !alreadyAsked.has(user.id)
        ? [{ kind: 'EMAIL_CONFIRMATION', recipient, hasOverdue: hasOverdue(usual) }]
        : [];
    }
    if (user.emailVerifiedAt && businessDayKey(user.emailVerifiedAt) === day) return [];
    const notice = isFirstMorningAfter(user.emailVerifiedAt, now) ? dueNoticeOf(debts, now, { firstMorning: true, loans, receivables }) : usual;
    return notice ? [{ kind: 'DUE_NOTICE', recipient, notice, hasOverdue: hasOverdue(notice) }] : [];
  });
  if (notices.length === 0) return null;
  return { organization, day, notices };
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
  firstClaimedAt: Date;
}

type DeliveryDb = Pick<PrismaClient, 'noticeDelivery'>;

export async function claimNoticeDelivery(
  db: DeliveryDb,
  key: NoticeDeliveryKey,
  now: Date,
): Promise<NoticeDeliveryClaim | null> {
  const identity = { organizationId: key.organizationId, userId: key.userId, day: asDay(key.day), kind: key.kind };
  await db.noticeDelivery.createMany({ data: [{ ...identity, createdAt: now }], skipDuplicates: true });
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
    select: { id: true, attempts: true, createdAt: true },
  });
  return { id: row.id, attempt: row.attempts, firstClaimedAt: row.createdAt };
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

export async function releaseNoticeDeliveryClaim(db: DeliveryDb, claim: NoticeDeliveryClaim): Promise<void> {
  await db.noticeDelivery.updateMany({
    where: { id: claim.id, status: 'SENDING', attempts: claim.attempt },
    data: { status: 'PENDING', attempts: { decrement: 1 }, lockedUntil: null },
  });
}
