import { apiInternalUrl, apiRequestHeaders } from '@/lib/api/forward';

export interface ApiSession {
  user: { id: string; email: string };
  session: { activeOrganizationId: string | null; channel: unknown };
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

function sessionFrom(body: unknown): ApiSession | null {
  if (!isRecord(body) || !isRecord(body.user) || !isRecord(body.session)) return null;
  const { id, email } = body.user;
  const { activeOrganizationId, channel } = body.session;
  if (typeof id !== 'string' || typeof email !== 'string') return null;
  return {
    user: { id, email },
    session: { activeOrganizationId: typeof activeOrganizationId === 'string' ? activeOrganizationId : null, channel },
  };
}

async function getSession({ headers }: { headers: Headers }): Promise<ApiSession | null> {
  if (!headers.get('cookie')) return null;
  const apiUrl = apiInternalUrl();
  if (!apiUrl) throw new Error('API_INTERNAL_URL no está configurada');
  const forwarded = apiRequestHeaders(headers);
  const sent = new Headers({ cookie: forwarded.get('cookie') ?? '' });
  const ip = forwarded.get('x-forwarded-for');
  if (ip) sent.set('x-forwarded-for', ip);
  const res = await fetch(new URL('/api/auth/get-session', apiUrl), { headers: sent, cache: 'no-store' });
  if (!res.ok) throw new Error(`La API respondió ${res.status} al leer la sesión`);
  return sessionFrom(await res.json());
}

export const apiSession = { api: { getSession } };
