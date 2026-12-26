import type { Logger } from 'pino';
import type { EmailSender } from './email-sender.js';
import { emailSenderFromEnv } from './resend.js';

export interface DueNoticeStartEnv {
  RESEND_API_KEY?: string | undefined;
  RESEND_API_URL?: string | undefined;
  EMAIL_FROM?: string | undefined;
  WEB_URL: string;
}

export type ScheduleDueNotices = (deps: { sender: EmailSender; webUrl: string; logger: Pick<Logger, 'info' | 'warn' | 'error'> }) => () => void;

export function startDueNotices(
  env: DueNoticeStartEnv,
  logger: Pick<Logger, 'info' | 'warn' | 'error'>,
  schedule: ScheduleDueNotices,
): () => void {
  const sender = emailSenderFromEnv(env);
  if (!sender) {
    logger.warn('Avisos por correo: falta RESEND_API_KEY. No se envía ningún correo');
    return () => undefined;
  }
  return schedule({ sender, webUrl: env.WEB_URL, logger });
}
