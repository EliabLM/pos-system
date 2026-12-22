const DEFAULT_DEVELOPMENT_API_URL = 'http://127.0.0.1:3001';

const NOT_FORWARDED_REQUEST_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'host',
  'content-length',
  'x-forwarded-for',
  'x-forwarded-host',
  'x-forwarded-port',
  'x-forwarded-proto',
  'x-real-ip',
]);

const NOT_RETURNED_RESPONSE_HEADERS = new Set([
  'connection',
  'keep-alive',
  'transfer-encoding',
  'content-encoding',
  'content-length',
  'set-cookie',
]);

type Fetch = (request: Request) => Promise<Response>;

export interface ForwardOptions {
  apiUrl: string | null;
  fetch?: Fetch;
}

export function apiInternalUrl(env: Partial<Record<string, string>> = process.env): string | null {
  if (env.API_INTERNAL_URL) return env.API_INTERNAL_URL;
  return env.NODE_ENV === 'production' ? null : DEFAULT_DEVELOPMENT_API_URL;
}

export function assertApiEnv(env: Partial<Record<string, string>>): void {
  if (env.NODE_ENV !== 'production' || env.NEXT_PHASE === 'phase-production-build') return;
  if (!env.API_INTERNAL_URL) {
    throw new Error('API_INTERNAL_URL es obligatoria en producción (dirección interna de la API, p. ej. http://server:3001)');
  }
}

export function clientIpOf(headers: Headers): string | null {
  const hops = (headers.get('x-forwarded-for') ?? '')
    .split(',')
    .map((hop) => hop.trim())
    .filter(Boolean);
  return hops.at(-1) ?? null;
}

export function apiRequestHeaders(incoming: Headers): Headers {
  const headers = new Headers();
  incoming.forEach((value, name) => {
    if (!NOT_FORWARDED_REQUEST_HEADERS.has(name)) headers.set(name, value);
  });
  const ip = clientIpOf(incoming);
  if (ip) headers.set('x-forwarded-for', ip);
  return headers;
}

const SAVED_IMAGES = '/api/images/';

function apiPathOf(pathname: string): string {
  return pathname.startsWith(SAVED_IMAGES) ? `/api/v1/images/${pathname.slice(SAVED_IMAGES.length)}` : pathname;
}

function problem(status: number, title: string, detail: string): Response {
  return new Response(JSON.stringify({ type: 'about:blank', title, status, detail }), {
    status,
    headers: { 'content-type': 'application/problem+json' },
  });
}

function responseFrom(upstream: Response): Response {
  const headers = new Headers();
  upstream.headers.forEach((value, name) => {
    if (!NOT_RETURNED_RESPONSE_HEADERS.has(name)) headers.set(name, value);
  });
  for (const cookie of upstream.headers.getSetCookie()) headers.append('set-cookie', cookie);
  return new Response(upstream.body, { status: upstream.status, statusText: upstream.statusText, headers });
}

export async function forwardToApi(request: Request, { apiUrl, fetch = globalThis.fetch }: ForwardOptions): Promise<Response> {
  if (!apiUrl) {
    console.error('API_INTERNAL_URL no está configurada: la web no puede llegar a la API');
    return problem(503, 'Servidor no disponible', 'El servicio no está disponible. Por favor intente más tarde');
  }
  const url = new URL(request.url);
  const target = new URL(`${apiPathOf(url.pathname)}${url.search}`, apiUrl);
  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
  try {
    const body = hasBody ? await request.arrayBuffer() : undefined;
    const headers = apiRequestHeaders(request.headers);
    if (body) headers.set('content-length', String(body.byteLength));
    const upstream = await fetch(new Request(target, { method: request.method, headers, body, redirect: 'manual' }));
    return responseFrom(upstream);
  } catch (error) {
    console.error('No se pudo reenviar la petición a la API:', error);
    return problem(502, 'Servidor no disponible', 'No se pudo conectar con el servidor. Por favor intente nuevamente');
  }
}
