import type { Logger } from 'pino';
import { prisma, systemDb } from '@pos/core/db';
import { isDueNoticeHour } from '@pos/core/due-notice';
import {
  claimNoticeDelivery,
  listDueNoticeOrganizations,
  loadOrganizationNotices,
  markNoticeDeliveryFailed,
  markNoticeDeliverySent,
  releaseNoticeDeliveryClaim,
  type NoticeDeliveryClaim,
  type OrganizationNotices,
  type OwnerNotice,
} from '@pos/core/due-notices';
import { EMAIL_DAILY_LIMIT, releaseEmailSlot, takeEmailSlot } from '@pos/core/email-quota';
import { emailConfirmationLink, issueEmailConfirmation } from '@pos/core/email-confirmation';
import { noticeUnsubscribeLinks, noticeUnsubscribeToken } from '@pos/core/notice-unsubscribe';
import { runAsTenant } from '@pos/core/tenant';
import { renderDueNoticeEmail } from './due-notice-email.js';
import { renderEmailConfirmationEmail } from './email-confirmation-email.js';
import { EmailSendError, type EmailMessage, type EmailSender } from './email-sender.js';

export const DUE_NOTICE_EVERY_MS = 5 * 60 * 1000;

export interface DueNoticeJobDependencies {
  sender: EmailSender;
  webUrl: string;
  logger: Pick<Logger, 'info' | 'warn' | 'error'>;
  clock?: () => Date;
  dailyLimit?: number;
  everyMs?: number;
}

export interface DueNoticeRun {
  sent: number;
  failed: number;
  capped: boolean;
}

const failureOf = (error: unknown) => (error instanceof EmailSendError ? { status: error.status } : { error: 'unexpected' });

const SENT_LOG = { DUE_NOTICE: 'aviso de vencimientos enviado', EMAIL_CONFIRMATION: 'confirmación del correo enviada' } as const;
const FAILED_LOG = { DUE_NOTICE: 'aviso de vencimientos no enviado', EMAIL_CONFIRMATION: 'confirmación del correo no enviada' } as const;

async function emailOf(
  deps: DueNoticeJobDependencies,
  organizationId: string,
  organizationName: string,
  owner: OwnerNotice,
  claim: NoticeDeliveryClaim,
): Promise<Pick<EmailMessage, 'subject' | 'text' | 'html' | 'headers'>> {
  if (owner.kind === 'DUE_NOTICE') {
    const links = noticeUnsubscribeLinks(deps.webUrl, noticeUnsubscribeToken(owner.recipient.userId, organizationId));
    const email = renderDueNoticeEmail({ organizationName, notice: owner.notice, webUrl: deps.webUrl, unsubscribeLink: links.page });
    return { ...email, headers: { 'List-Unsubscribe': `<${links.oneClick}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } };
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
  const limit = deps.dailyLimit ?? EMAIL_DAILY_LIMIT;
  const everyMs = deps.everyMs ?? DUE_NOTICE_EVERY_MS;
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
    const slot = await takeEmailSlot(systemDb, now, limit);
    if (!slot.taken) {
      await releaseNoticeDeliveryClaim(prisma, claim);
      run.capped = true;
      if (slot.first) {
        deps.logger.error(
          { event: 'email_daily_limit_reached', day: slot.day, limit, sent: slot.sent },
          'Tope diario de correos de POS alcanzado: no salen más hoy',
        );
      }
      return;
    }
    let providerId: string;
    try {
      const email = await emailOf(deps, organization.id, organization.name, owner, claim);
      ({ id: providerId } = await deps.sender.send({ to: owner.recipient.email, ...email, idempotencyKey: `notice-delivery/${claim.id}` }));
    } catch (error) {
      await releaseEmailSlot(systemDb, slot.day);
      await markNoticeDeliveryFailed(prisma, claim);
      run.failed += 1;
      deps.logger.warn({ ...context, ...failureOf(error) }, FAILED_LOG[owner.kind]);
      if (!isDueNoticeHour(new Date(clock().getTime() + everyMs))) {
        deps.logger.error({ ...context, event: 'notice_retries_exhausted', kind: owner.kind }, 'Un correo agotó sus reintentos y hoy no sale');
      }
      continue;
    }
    await markNoticeDeliverySent(prisma, claim, providerId, clock());
    run.sent += 1;
    deps.logger.info(context, SENT_LOG[owner.kind]);
  }
}

async function visitOrganizations(
  deps: DueNoticeJobDependencies,
  organizationIds: string[],
  clock: () => Date,
  run: DueNoticeRun,
  pass: 'overdue' | 'rest',
): Promise<string[]> {
  const later: string[] = [];
  for (const organizationId of organizationIds) {
    if (run.capped) break;
    try {
      await runAsTenant(organizationId, async () => {
        const now = clock();
        if (!isDueNoticeHour(now)) return;
        const due = await loadOrganizationNotices(prisma, organizationId, now);
        if (!due) return;
        const first = due.notices.filter((owner) => owner.hasOverdue);
        const rest = due.notices.filter((owner) => !owner.hasOverdue);
        if (pass === 'overdue' && rest.length > 0) later.push(organizationId);
        await sendOrganization(deps, { ...due, notices: pass === 'overdue' ? first : rest }, clock, run);
      });
    } catch (error) {
      deps.logger.error({ organizationId, error: error instanceof Error ? error.name : 'unknown' }, 'aviso de vencimientos: falló el negocio');
    }
  }
  return later;
}

export async function runDueNotices(deps: DueNoticeJobDependencies): Promise<DueNoticeRun> {
  const clock = deps.clock ?? (() => new Date());
  const run: DueNoticeRun = { sent: 0, failed: 0, capped: false };
  if (!isDueNoticeHour(clock())) return run;
  const organizationIds = await listDueNoticeOrganizations(systemDb);
  const later = await visitOrganizations(deps, organizationIds, clock, run, 'overdue');
  await visitOrganizations(deps, later, clock, run, 'rest');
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
      await runDueNotices({ ...deps, everyMs });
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
