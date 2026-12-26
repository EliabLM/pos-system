import { EmailSendError, type EmailMessage, type EmailSender } from './email-sender.js';
import { POS_EMAIL_TAG } from './resend-events.js';

export const RESEND_URL = 'https://api.resend.com/emails';
export const DEFAULT_EMAIL_FROM = 'POS Ágil <no-responder@posagil.com>';
const TIMEOUT_MS = 15_000;

export interface ResendOptions {
  apiKey: string;
  from?: string | undefined;
  url?: string | undefined;
  fetch?: typeof fetch;
}

export function createResendSender({ apiKey, from = DEFAULT_EMAIL_FROM, url = RESEND_URL, fetch: send = fetch }: ResendOptions): EmailSender {
  return {
    async send(message: EmailMessage) {
      let response: Response;
      try {
        response = await send(url, {
          method: 'POST',
          headers: {
            authorization: `Bearer ${apiKey}`,
            'content-type': 'application/json',
            'idempotency-key': message.idempotencyKey,
          },
          body: JSON.stringify({
            from,
            to: [message.to],
            subject: message.subject,
            html: message.html,
            text: message.text,
            ...(message.headers ? { headers: message.headers } : {}),
            tags: [POS_EMAIL_TAG],
          }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch {
        throw new EmailSendError(null);
      }
      if (!response.ok) throw new EmailSendError(response.status);
      const body = (await response.json().catch(() => null)) as { id?: unknown } | null;
      if (typeof body?.id !== 'string') throw new EmailSendError(response.status);
      return { id: body.id };
    },
  };
}

export function emailSenderFromEnv(env: {
  RESEND_API_KEY?: string | undefined;
  RESEND_API_URL?: string | undefined;
  EMAIL_FROM?: string | undefined;
}): EmailSender | null {
  const apiKey = env.RESEND_API_KEY?.trim();
  if (!apiKey) return null;
  return createResendSender({ apiKey, from: env.EMAIL_FROM?.trim() || undefined, url: env.RESEND_API_URL?.trim() || undefined });
}
