import type { Logger } from 'pino';
import { prisma, systemDb } from '@pos/core/db';
import { isDueNoticeHour } from '@pos/core/due-notice';
import {
  claimNoticeDelivery,
  listDueNoticeOrganizations,
  loadOrganizationNotices,
  markNoticeDeliveryFailed,
  markNoticeDeliverySent,
  type NoticeDeliveryClaim,
  type OrganizationNotices,
  type OwnerNotice,
} from '@pos/core/due-notices';
import { emailConfirmationLink, issueEmailConfirmation } from '@pos/core/email-confirmation';
import { runAsTenant } from '@pos/core/tenant';
import { renderDueNoticeEmail, type RenderedEmail } from './due-notice-email.js';
import { renderEmailConfirmationEmail } from './email-confirmation-email.js';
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

const SENT_LOG = { DUE_NOTICE: 'aviso de vencimientos enviado', EMAIL_CONFIRMATION: 'confirmación del correo enviada' } as const;
const FAILED_LOG = { DUE_NOTICE: 'aviso de vencimientos no enviado', EMAIL_CONFIRMATION: 'confirmación del correo no enviada' } as const;

async function emailOf(
  deps: DueNoticeJobDependencies,
  organizationName: string,
  owner: OwnerNotice,
  claim: NoticeDeliveryClaim,
): Promise<RenderedEmail> {
  if (owner.kind === 'DUE_NOTICE') {
    return renderDueNoticeEmail({ organizationName, recipientName: owner.recipient.name, notice: owner.notice, webUrl: deps.webUrl });
  }
  const token = await issueEmailConfirmation(
    { userId: owner.recipient.userId, email: owner.recipient.email, nonce: claim.id },
    claim.firstClaimedAt,
  );
  return renderEmailConfirmationEmail({ organizationName, link: emailConfirmationLink(deps.webUrl, token) });
}

async function sendOrganization(
  deps: DueNoticeJobDependencies,
  { organization, day, notices }: OrganizationNotices,
  clock: () => Date,
  run: DueNoticeRun,
): Promise<void> {
  for (const owner of notices) {
    const now = clock();
    if (!isDueNoticeHour(now)) return;
    const claim = await claimNoticeDelivery(
      prisma,
      { organizationId: organization.id, userId: owner.recipient.userId, day, kind: owner.kind },
      now,
    );
    if (!claim) continue;
    const context = { organizationId: organization.id, deliveryId: claim.id, attempt: claim.attempt };
    try {
      const email = await emailOf(deps, organization.name, owner, claim);
      const { id } = await deps.sender.send({ to: owner.recipient.email, ...email, idempotencyKey: `notice-delivery/${claim.id}` });
      await markNoticeDeliverySent(prisma, claim, id, clock());
      run.sent += 1;
      deps.logger.info(context, SENT_LOG[owner.kind]);
    } catch (error) {
      await markNoticeDeliveryFailed(prisma, claim);
      run.failed += 1;
      deps.logger.warn({ ...context, ...failureOf(error) }, FAILED_LOG[owner.kind]);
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
        const due = await loadOrganizationNotices(prisma, organizationId, now);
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
