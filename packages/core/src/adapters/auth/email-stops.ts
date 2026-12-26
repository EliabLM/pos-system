import type { EmailStopReason, Prisma } from '../../generated/prisma/client.js';
import { systemDb } from '../prisma/db.js';

export interface EmailStopReport {
  email: string;
  reason: EmailStopReason;
  reportedAt: Date;
}

const CONFIRMATION_PREFIX = 'email-confirmation:';

export async function recordEmailStop({ email, reason, reportedAt }: EmailStopReport): Promise<number> {
  const users = await systemDb.user.findMany({
    where: { email: { equals: email.trim(), mode: 'insensitive' }, isDeleted: false, emailStoppedAt: null },
    select: { id: true, emailVerifiedAt: true },
  });
  let stopped = 0;
  for (const user of users) {
    const pending = await systemDb.verification.findFirst({
      where: { identifier: `${CONFIRMATION_PREFIX}${user.id}` },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });
    const since = Math.max(user.emailVerifiedAt?.getTime() ?? 0, pending?.createdAt.getTime() ?? 0);
    if (reportedAt.getTime() < since) continue;
    const { count } = await systemDb.user.updateMany({
      where: { id: user.id, emailStoppedAt: null },
      data: { emailStoppedAt: reportedAt, emailStopReason: reason },
    });
    stopped += count;
  }
  return stopped;
}

export async function clearEmailStop(tx: Pick<Prisma.TransactionClient, 'user'>, userId: string): Promise<void> {
  await tx.user.updateMany({
    where: { id: userId, emailStoppedAt: { not: null } },
    data: { emailStoppedAt: null, emailStopReason: null, emailVerified: false },
  });
}
