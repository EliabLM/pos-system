import type { Logger } from 'pino';
import { prisma, systemDb } from '@pos/core/db';
import { isDueNoticeHour } from '@pos/core/due-notice';
import {
  claimNoticeDelivery,
  listDueNoticeOrganizations,
  loadOrganizationDueNotice,
  markNoticeDeliveryFailed,
  markNoticeDeliverySent,
  type OrganizationDueNotice,
} from '@pos/core/due-notices';
import { runAsTenant } from '@pos/core/tenant';
import { renderDueNoticeEmail } from './due-notice-email.js';
import { EmailSendError, type EmailSender } from './email-sender.js';

export const DUE_NOTICE_EVERY_MS = 5 * 60 * 1000;

export interface DueNoticeJobDependencies {
  sender: EmailSender;
  webUrl: string;
  logger: Pick<Logger, 'info' | 'warn' | 'error'>;
  clock?: () => Date;
}

export interface DueNoticeRun {
  sent: number;
  failed: number;
}

const failureOf = (error: unknown) => (error instanceof EmailSendError ? { status: error.status } : { error: 'unexpected' });

async function sendOrganization(
  deps: DueNoticeJobDependencies,
  { organization, recipients, notice }: OrganizationDueNotice,
  clock: () => Date,
  run: DueNoticeRun,
): Promise<void> {
  for (const recipient of recipients) {
    const now = clock();
    if (!isDueNoticeHour(now)) return;
    const claim = await claimNoticeDelivery(
      prisma,
      { organizationId: organization.id, userId: recipient.userId, day: notice.day, kind: 'DUE_NOTICE' },
      now,
    );
    if (!claim) continue;
    const email = renderDueNoticeEmail({ organizationName: organization.name, recipientName: recipient.name, notice, webUrl: deps.webUrl });
    const context = { organizationId: organization.id, deliveryId: claim.id, attempt: claim.attempt };
    try {
      const { id } = await deps.sender.send({ to: recipient.email, ...email, idempotencyKey: `notice-delivery/${claim.id}` });
      await markNoticeDeliverySent(prisma, claim, id, clock());
      run.sent += 1;
      deps.logger.info(context, 'aviso de vencimientos enviado');
    } catch (error) {
      await markNoticeDeliveryFailed(prisma, claim);
      run.failed += 1;
      deps.logger.warn({ ...context, ...failureOf(error) }, 'aviso de vencimientos no enviado');
    }
  }
}

export async function runDueNotices(deps: DueNoticeJobDependencies): Promise<DueNoticeRun> {
  const clock = deps.clock ?? (() => new Date());
  const run: DueNoticeRun = { sent: 0, failed: 0 };
  if (!isDueNoticeHour(clock())) return run;
  const organizationIds = await listDueNoticeOrganizations(systemDb);
  for (const organizationId of organizationIds) {
    try {
      await runAsTenant(organizationId, async () => {
        const now = clock();
        if (!isDueNoticeHour(now)) return;
        const due = await loadOrganizationDueNotice(prisma, organizationId, now);
        if (due) await sendOrganization(deps, due, clock, run);
      });
    } catch (error) {
      deps.logger.error({ organizationId, error: error instanceof Error ? error.name : 'unknown' }, 'aviso de vencimientos: falló el negocio');
    }
  }
  return run;
}

export function scheduleDueNotices(
  deps: DueNoticeJobDependencies,
  { everyMs = DUE_NOTICE_EVERY_MS }: { everyMs?: number } = {},
): () => void {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await runDueNotices(deps);
    } catch {
      deps.logger.error('aviso de vencimientos: la tarea falló');
    } finally {
      running = false;
    }
  };
  const timer = setInterval(() => void tick(), everyMs);
  timer.unref();
  void tick();
  return () => clearInterval(timer);
}
