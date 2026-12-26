import { createHmac, timingSafeEqual } from 'node:crypto';
import type { EmailStopReport } from '@pos/core/email-stops';

export const POS_EMAIL_TAG = { name: 'app', value: 'pos' } as const;
export const SIGNATURE_TOLERANCE_SECONDS = 5 * 60;

export interface SignedDelivery {
  id: string | undefined;
  timestamp: string | undefined;
  signature: string | undefined;
  body: Buffer;
}

const keyOf = (secret: string) => Buffer.from(secret.startsWith('whsec_') ? secret.slice('whsec_'.length) : secret, 'base64');

export const usableWebhookSecret = (secret: string | null | undefined): string | null =>
  secret && keyOf(secret.trim()).length > 0 ? secret.trim() : null;

export function isSignedByResend(secret: string, { id, timestamp, signature, body }: SignedDelivery, now: Date): boolean {
  if (!id || !timestamp || !signature || !/^\d+$/.test(timestamp)) return false;
  if (Math.abs(now.getTime() / 1000 - Number(timestamp)) > SIGNATURE_TOLERANCE_SECONDS) return false;
  const expected = createHmac('sha256', keyOf(secret)).update(`${id}.${timestamp}.`).update(body).digest();
  return signature.split(' ').some((entry) => {
    const [version, value] = entry.split(',');
    if (version !== 'v1' || !value) return false;
    const given = Buffer.from(value, 'base64');
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

function sentByPos(tags: unknown): boolean {
  if (Array.isArray(tags)) return tags.some((tag) => isRecord(tag) && tag.name === POS_EMAIL_TAG.name && tag.value === POS_EMAIL_TAG.value);
  return isRecord(tags) && tags[POS_EMAIL_TAG.name] === POS_EMAIL_TAG.value;
}

const reasonOf = (type: unknown, data: Record<string, unknown>): EmailStopReport['reason'] | null => {
  if (type === 'email.complained') return 'COMPLAINT';
  if (type === 'email.suppressed') return 'SUPPRESSED';
  if (type === 'email.bounced' && isRecord(data.bounce) && data.bounce.type === 'Permanent') return 'BOUNCE';
  return null;
};

export function stopsOf(event: unknown, receivedAt: Date): EmailStopReport[] {
  if (!isRecord(event) || !isRecord(event.data) || !sentByPos(event.data.tags)) return [];
  const reason = reasonOf(event.type, event.data);
  if (!reason) return [];
  const created = typeof event.created_at === 'string' ? new Date(event.created_at) : null;
  const reportedAt = created && !Number.isNaN(created.getTime()) ? created : receivedAt;
  const to = Array.isArray(event.data.to) ? event.data.to : [];
  return to.filter((email): email is string => typeof email === 'string' && email.includes('@')).map((email) => ({ email, reason, reportedAt }));
}

export const eventTypeOf = (event: unknown): string => (isRecord(event) && typeof event.type === 'string' ? event.type.slice(0, 40) : 'unknown');
