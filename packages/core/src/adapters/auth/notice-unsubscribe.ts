import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Actor } from '../../domain/actor.js';
import { runAsTenant } from '../../application/tenant-context.js';
import { prisma, systemDb } from '../prisma/db.js';
import { ACTIVE_MEMBERSHIP_WHERE } from '../prisma/membership-rules.js';
import { setDueNoticeEnabled } from '../prisma/notice-preferences.js';

export const NOTICE_UNSUBSCRIBE_PAGE_PATH = '/avisos/apagar';
export const NOTICE_UNSUBSCRIBE_API_PATH = '/api/v1/notice-unsubscribe';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SIGNATURE = /^[A-Za-z0-9_-]{43}$/;

function authSecret(): string {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error('Falta BETTER_AUTH_SECRET para firmar el enlace de baja del aviso');
  return secret;
}

const signatureOf = (userId: string, organizationId: string) =>
  createHmac('sha256', authSecret()).update(`notice-unsubscribe/v1:${userId}:${organizationId}`).digest('base64url');

export function noticeUnsubscribeToken(userId: string, organizationId: string): string {
  return `${userId}.${organizationId}.${signatureOf(userId, organizationId)}`;
}

export interface NoticeUnsubscribeLinks {
  page: string;
  oneClick: string;
}

export function noticeUnsubscribeLinks(webUrl: string, token: string): NoticeUnsubscribeLinks {
  const page = new URL(NOTICE_UNSUBSCRIBE_PAGE_PATH, webUrl);
  page.searchParams.set('token', token);
  const oneClick = new URL(NOTICE_UNSUBSCRIBE_API_PATH, webUrl);
  oneClick.searchParams.set('token', token);
  return { page: page.toString(), oneClick: oneClick.toString() };
}

interface Signed {
  userId: string;
  organizationId: string;
}

function verified(token: unknown): Signed | null {
  if (typeof token !== 'string') return null;
  const [userId, organizationId, signature, ...rest] = token.split('.');
  if (rest.length > 0 || !userId || !organizationId || !signature) return null;
  if (!UUID.test(userId) || !UUID.test(organizationId) || !SIGNATURE.test(signature)) return null;
  const expected = Buffer.from(signatureOf(userId, organizationId));
  const given = Buffer.from(signature);
  return given.length === expected.length && timingSafeEqual(given, expected) ? { userId, organizationId } : null;
}

export interface NoticeUnsubscribeTarget {
  organizationName: string;
}

async function targetOf(token: unknown): Promise<(Signed & NoticeUnsubscribeTarget) | null> {
  const signed = verified(token);
  if (!signed) return null;
  const membership = await systemDb.membership.findFirst({
    where: {
      userId: signed.userId,
      organizationId: signed.organizationId,
      role: 'OWNER',
      ...ACTIVE_MEMBERSHIP_WHERE,
      user: { isActive: true, isDeleted: false },
    },
    select: { organization: { select: { name: true } } },
  });
  return membership ? { ...signed, organizationName: membership.organization.name } : null;
}

export async function previewNoticeUnsubscribe(token: unknown): Promise<NoticeUnsubscribeTarget | null> {
  const target = await targetOf(token);
  return target ? { organizationName: target.organizationName } : null;
}

export async function applyNoticeUnsubscribe(token: unknown): Promise<NoticeUnsubscribeTarget | null> {
  const target = await targetOf(token);
  if (!target) return null;
  const actor: Actor = {
    userId: target.userId,
    organizationId: target.organizationId,
    role: 'OWNER',
    storeId: null,
    channel: { kind: 'WEB' },
  };
  await runAsTenant(target.organizationId, () => setDueNoticeEnabled(prisma, actor, false));
  return { organizationName: target.organizationName };
}
