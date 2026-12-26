import type { PrismaClient } from '../../generated/prisma/client.js';

export const EMAIL_DAILY_LIMIT = 80;

type QuotaDb = Pick<PrismaClient, '$executeRaw' | '$queryRaw'>;

export const emailQuotaDay = (now: Date): string => now.toISOString().slice(0, 10);

const asDay = (day: string) => new Date(`${day}T00:00:00.000Z`);

export async function reserveEmailSlot(db: QuotaDb, day: string, limit: number): Promise<boolean> {
  if (limit < 1) return false;
  const changed = await db.$executeRaw`
    INSERT INTO email_quotas (day, sent) VALUES (${asDay(day)}::date, 1)
    ON CONFLICT (day) DO UPDATE SET sent = email_quotas.sent + 1, updated_at = now()
    WHERE email_quotas.sent < ${limit}`;
  return changed > 0;
}

export async function releaseEmailSlot(db: QuotaDb, day: string): Promise<void> {
  await db.$executeRaw`UPDATE email_quotas SET sent = GREATEST(sent - 1, 0), updated_at = now() WHERE day = ${asDay(day)}::date`;
}

export async function markEmailLimitReached(db: QuotaDb, day: string, now: Date): Promise<{ first: boolean; sent: number }> {
  await db.$executeRaw`INSERT INTO email_quotas (day, sent) VALUES (${asDay(day)}::date, 0) ON CONFLICT (day) DO NOTHING`;
  const changed = await db.$executeRaw`
    UPDATE email_quotas SET cap_reached_at = ${now}, updated_at = now()
    WHERE day = ${asDay(day)}::date AND cap_reached_at IS NULL`;
  const [row] = await db.$queryRaw<{ sent: number }[]>`
    SELECT sent FROM email_quotas WHERE day = ${asDay(day)}::date`;
  return { first: changed > 0, sent: row?.sent ?? 0 };
}

export type EmailSlot = { taken: true; day: string } | { taken: false; day: string; first: boolean; sent: number };

export async function takeEmailSlot(db: QuotaDb, now: Date, limit: number): Promise<EmailSlot> {
  const day = emailQuotaDay(now);
  if (await reserveEmailSlot(db, day, limit)) return { taken: true, day };
  return { taken: false, day, ...(await markEmailLimitReached(db, day, now)) };
}
