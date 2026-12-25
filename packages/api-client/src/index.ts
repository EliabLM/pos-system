import createClient from 'openapi-fetch';
import type { ImageUpload, PaymentReceiptUpload, paths, Problem } from '@pos/dto-types';

type Cookie = string | null | undefined;

export interface ApiClientOptions {
  baseUrl: string;
  getCookie?: () => Cookie | Promise<Cookie>;
  fetch?: (request: Request) => Promise<Response>;
}

export function createApiClient({ baseUrl, getCookie, fetch }: ApiClientOptions) {
  const client = createClient<paths>({
    baseUrl,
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

function toProblem(body: unknown, status: number): Problem {
  if (isProblem(body)) return body;
  const message = typeof body === 'object' && body !== null && 'message' in body ? body.message : undefined;
  const detail = typeof message === 'string' ? message : 'No se pudo completar la petición';
  return { type: 'about:blank', title: detail, status, detail };
}

export async function unwrap<Data>(
  call: Promise<{ data?: Data; error?: unknown; response: Response }>,
): Promise<Data> {
  const { data, error, response } = await call;
  if (!response.ok) throw new ApiClientError(toProblem(error, response.status));
  return data as Data;
}

const runtimeCrypto = (globalThis as { crypto?: Partial<Pick<Crypto, 'randomUUID' | 'getRandomValues'>> }).crypto;

export function newIdempotencyKey(): string {
  if (runtimeCrypto?.randomUUID) return runtimeCrypto.randomUUID();
  const bytes = new Uint8Array(16);
  if (runtimeCrypto?.getRandomValues) runtimeCrypto.getRandomValues(bytes);
  else for (let index = 0; index < bytes.length; index++) bytes[index] = Math.floor(Math.random() * 256);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export interface NativeFile {
  uri: string;
  name: string;
  type: string;
}

export function uploadImage(api: ApiClient, file: Blob | NativeFile, name = 'imagen'): Promise<ImageUpload> {
  const form = new FormData();
  if (typeof Blob !== 'undefined' && file instanceof Blob) form.append('file', file, name);
  else form.append('file', file as unknown as Blob);
  return unwrap(api.POST('/api/v1/images', { body: form as unknown as { file: string } }));
}

export function uploadPaymentReceipt(api: ApiClient, file: Blob | NativeFile, name = 'soporte'): Promise<PaymentReceiptUpload> {
  const form = new FormData();
  if (typeof Blob !== 'undefined' && file instanceof Blob) form.append('file', file, name);
  else form.append('file', file as unknown as Blob);
  return unwrap(api.POST('/api/v1/payment-receipts', { body: form as unknown as { file: string } }));
}

export async function discardImage(api: ApiClient, key: string): Promise<void> {
  const { error, response } = await api.DELETE('/api/v1/images/{key}', {
    params: { path: { key } },
    pathSerializer: (pathname) => pathname.replace('{key}', key.split('/').map(encodeURIComponent).join('/')),
  });
  if (!response.ok) throw new ApiClientError(toProblem(error, response.status));
}
