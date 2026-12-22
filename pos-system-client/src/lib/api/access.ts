import { ApiClientError, createApiClient, unwrap, type ApiClient } from '@pos/api-client';
import type { MeAccess } from '@pos/dto-types';
import { apiInternalUrl, apiRequestHeaders } from './forward';

export type Access =
  | { kind: 'member'; role: 'OWNER' | 'ADMIN' }
  | { kind: 'onboarding' }
  | { kind: 'blocked'; reason: 'organizacion-desactivada' | 'membresia-suspendida' }
  | { kind: 'unauthenticated' }
  | { kind: 'busy' };

export function accessFrom(access: MeAccess): Access {
  if (access.state === 'member') return { kind: 'member', role: access.role };
  if (access.state === 'blocked') return { kind: 'blocked', reason: access.reason };
  return { kind: 'onboarding' };
}

export async function fetchAccess(client: ApiClient): Promise<Access> {
  try {
    return accessFrom(await unwrap(client.GET('/api/v1/me/access')));
  } catch (error) {
    if (error instanceof ApiClientError && error.status === 401) return { kind: 'unauthenticated' };
    if (error instanceof ApiClientError && error.status === 429) return { kind: 'busy' };
    throw error;
  }
}

export function accessClientFor(incoming: Headers): ApiClient | null {
  const baseUrl = apiInternalUrl();
  const sent = apiRequestHeaders(incoming);
  const cookie = sent.get('cookie');
  if (!baseUrl || !cookie) return null;
  return createApiClient({
    baseUrl,
    getCookie: () => cookie,
    fetch: (request) => {
      const ip = sent.get('x-forwarded-for');
      if (ip) request.headers.set('x-forwarded-for', ip);
      return fetch(request, { cache: 'no-store' });
    },
  });
}

export async function currentAccess(incoming: Headers): Promise<Access> {
  const client = accessClientFor(incoming);
  if (!client) {
    if (!apiInternalUrl()) throw new Error('API_INTERNAL_URL no está configurada');
    return { kind: 'unauthenticated' };
  }
  return fetchAccess(client);
}

export function landingFor(access: Access): string | null {
  if (access.kind === 'member') return '/dashboard';
  if (access.kind === 'onboarding') return '/onboarding';
  if (access.kind === 'blocked') return `/auth/login?motivo=${access.reason}`;
  if (access.kind === 'unauthenticated') return '/auth/login';
  return null;
}
