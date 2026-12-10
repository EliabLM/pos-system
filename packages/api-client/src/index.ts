import createClient from 'openapi-fetch';
import type { ImageUpload, paths, Problem } from '@pos/dto-types';

/**
 * Client of `pos-system-server`, typed by the OpenAPI contract: every path,
 * parameter and response comes from `@pos/dto-types`.
 *
 * ```ts
 * const api = createApiClient({ baseUrl, getCookie: () => authClient.getCookie() });
 * const me = await unwrap(api.GET('/api/v1/me'));
 * ```
 */
type Cookie = string | null | undefined;

export interface ApiClientOptions {
  /** Origin of the API, without `/api/v1`: the paths already carry it. */
  baseUrl: string;
  /** Session cookie to send, for consumers without a cookie jar (the mobile app). */
  getCookie?: () => Cookie | Promise<Cookie>;
  fetch?: (request: Request) => Promise<Response>;
}

export function createApiClient({ baseUrl, getCookie, fetch }: ApiClientOptions) {
  const client = createClient<paths>({
    baseUrl,
    // The cookie given by hand must be the only one sent.
    ...(getCookie ? { credentials: 'omit' as const } : {}),
    ...(fetch ? { fetch } : {}),
  });
  client.use({
    async onRequest({ request }) {
      const cookie = await getCookie?.();
      if (cookie) request.headers.set('cookie', cookie);
      return request;
    },
  });
  return client;
}

export type ApiClient = ReturnType<typeof createApiClient>;

/** An error response of the API. */
export class ApiClientError extends Error {
  readonly status: number;

  constructor(readonly problem: Problem) {
    super(problem.detail);
    this.name = 'ApiClientError';
    this.status = problem.status;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

const isProblem = (body: unknown): body is Problem =>
  typeof body === 'object' && body !== null && 'type' in body && 'status' in body && 'detail' in body;

/** `/api/auth` and a proxy in front do not answer problems: give them that shape too. */
function toProblem(body: unknown, status: number): Problem {
  if (isProblem(body)) return body;
  const message = typeof body === 'object' && body !== null && 'message' in body ? body.message : undefined;
  const detail = typeof message === 'string' ? message : 'No se pudo completar la petición';
  return { type: 'about:blank', title: detail, status, detail };
}

/** The data of a call, or an `ApiClientError`: what a TanStack Query function needs. */
export async function unwrap<Data>(
  call: Promise<{ data?: Data; error?: unknown; response: Response }>,
): Promise<Data> {
  const { data, error, response } = await call;
  if (!response.ok) throw new ApiClientError(toProblem(error, response.status));
  return data as Data;
}

/** The random source of the runtime; React Native may not have one. */
const runtimeCrypto = (globalThis as { crypto?: Partial<Pick<Crypto, 'randomUUID' | 'getRandomValues'>> }).crypto;

/**
 * A new `Idempotency-Key` (UUID v4) for one attempt of a write (ADR 0003).
 * Create it when the attempt starts and send the same one on every retry of it.
 */
export function newIdempotencyKey(): string {
  if (runtimeCrypto?.randomUUID) return runtimeCrypto.randomUUID();
  const bytes = new Uint8Array(16);
  if (runtimeCrypto?.getRandomValues) runtimeCrypto.getRandomValues(bytes);
  // Without a secure source a key only has to be unique for one person in 24 hours.
  else for (let index = 0; index < bytes.length; index++) bytes[index] = Math.floor(Math.random() * 256);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** A file of React Native (camera or gallery): what its `FormData` takes. */
export interface NativeFile {
  uri: string;
  name: string;
  type: string;
}

/**
 * Uploads the image of a product (`POST /api/v1/images`, owner only) and gives
 * its key and the URL the API serves it at. JPG, PNG or WebP, up to the
 * server's limit; the server turns it into WebP.
 */
export function uploadImage(api: ApiClient, file: Blob | NativeFile, name = 'imagen'): Promise<ImageUpload> {
  const form = new FormData();
  if (typeof Blob !== 'undefined' && file instanceof Blob) form.append('file', file, name);
  // React Native's FormData reads `{ uri, name, type }`; the web's types only know Blob.
  else form.append('file', file as unknown as Blob);
  // The contract types the multipart field as a string; the body that travels is the form.
  return unwrap(api.POST('/api/v1/images', { body: form as unknown as { file: string } }));
}
