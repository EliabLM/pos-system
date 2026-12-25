import { ApiClientError, unwrap, type ApiClient } from '@pos/api-client';
import type { Me } from '@pos/dto-types';
import type { SessionUser } from '@/interfaces';
import { api } from './client';

export type CurrentUser = { status: 'ok'; user: SessionUser } | { status: 'unauthenticated' } | { status: 'no-organization' }
  | { status: 'busy' };

export function userFromMe(me: Me): SessionUser {
  return {
    id: me.user.id,
    name: me.user.name,
    email: me.user.email,
    role: me.role,
    organizationId: me.organization.id,
    storeId: me.store?.id ?? null,
    organization: me.organization,
    store: me.store,
    paymentReceipts: me.features.paymentReceipts,
  };
}

export async function fetchCurrentUser(client: ApiClient = api): Promise<CurrentUser> {
  try {
    return { status: 'ok', user: userFromMe(await unwrap(client.GET('/api/v1/me'))) };
  } catch (error) {
    if (error instanceof ApiClientError && error.status === 401) return { status: 'unauthenticated' };
    if (error instanceof ApiClientError && error.status === 403) return { status: 'no-organization' };
    if (error instanceof ApiClientError && error.status === 429) return { status: 'busy' };
    throw error;
  }
}

export const BUSY_RETRY_DELAYS_MS = [3000, 5000, 10000, 15000, 20000] as const;

export interface WaitOptions {
  sleep?: (ms: number) => Promise<void>;
  onBusy?: () => void;
  delays?: readonly number[];
}

export async function waitForCurrentUser(
  client: ApiClient = api,
  { sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), onBusy, delays = BUSY_RETRY_DELAYS_MS }: WaitOptions = {},
): Promise<CurrentUser> {
  let current = await fetchCurrentUser(client);
  for (const delay of delays) {
    if (current.status !== 'busy') return current;
    onBusy?.();
    await sleep(delay);
    current = await fetchCurrentUser(client);
  }
  return current;
}
