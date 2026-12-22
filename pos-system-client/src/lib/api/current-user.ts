import { ApiClientError, unwrap, type ApiClient } from '@pos/api-client';
import type { Me } from '@pos/dto-types';
import type { SessionUser } from '@/interfaces';
import { api } from './client';

export type CurrentUser = { status: 'ok'; user: SessionUser } | { status: 'unauthenticated' } | { status: 'no-organization' };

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
  };
}

export async function fetchCurrentUser(client: ApiClient = api): Promise<CurrentUser> {
  try {
    return { status: 'ok', user: userFromMe(await unwrap(client.GET('/api/v1/me'))) };
  } catch (error) {
    if (error instanceof ApiClientError && error.status === 401) return { status: 'unauthenticated' };
    if (error instanceof ApiClientError && error.status === 403) return { status: 'no-organization' };
    throw error;
  }
}
