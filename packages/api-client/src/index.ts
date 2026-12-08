import createClient from 'openapi-fetch';
import type { paths, Problem } from '@pos/dto-types';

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
