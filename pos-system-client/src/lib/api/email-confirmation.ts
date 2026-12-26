import { unwrap, type ApiClient } from '@pos/api-client';
import type { EmailConfirmation } from '@pos/dto-types';
import { BUSINESS_TIME_ZONE } from '../time';
import { api } from './client';
import { callApi } from './call';

export type ResendResult =
  | { kind: 'sent'; status: EmailConfirmation }
  | { kind: 'limit'; retryAfterSeconds: number | null };

export async function fetchEmailConfirmation(client: ApiClient = api): Promise<EmailConfirmation> {
  return unwrap(client.GET('/api/v1/me/email-confirmation'));
}

const secondsOf = (header: string | null): number | null => {
  if (header === null || !/^\d+$/.test(header.trim())) return null;
  return Number(header.trim());
};

export async function resendEmailConfirmation(client: ApiClient = api): Promise<ResendResult> {
  const { data, error, response } = await client.POST('/api/v1/me/email-confirmation');
  if (response.status === 429) return { kind: 'limit', retryAfterSeconds: secondsOf(response.headers.get('retry-after')) };
  return { kind: 'sent', status: await callApi(Promise.resolve({ data, error, response })) };
}

const clock = new Intl.DateTimeFormat('es-CO', {
  timeZone: BUSINESS_TIME_ZONE,
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});

export const retryTimeText = (retryAfterSeconds: number, now: Date = new Date()): string =>
  clock
    .format(new Date(now.getTime() + retryAfterSeconds * 1000))
    .replace(/[\u202f\u00a0]/g, ' ')
    .replace(/\s?([ap])\.?\s?m\.?/i, (_, half: string) => ` ${half.toLowerCase()}. m.`);
