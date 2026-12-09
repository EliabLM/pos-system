import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ApiClientError, createApiClient, newIdempotencyKey, unwrap } from '@pos/api-client';
import { createApp } from '../app.js';
import { listen } from '../test/listen.js';

describe('@pos/api-client contra la API', () => {
  let server: Awaited<ReturnType<typeof listen>>;
  beforeAll(async () => {
    server = await listen(createApp({ checkDatabase: async () => undefined }));
  });
  afterAll(() => server.close());

  it('entrega la respuesta tipada', async () => {
    const api = createApiClient({ baseUrl: server.url });

    await expect(unwrap(api.GET('/api/v1/health'))).resolves.toEqual({ status: 'ok' });
  });

  it('convierte un error en ApiClientError con su problema RFC 9457', async () => {
    const api = createApiClient({ baseUrl: server.url });

    const error = await unwrap(api.GET('/api/v1/me')).catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(ApiClientError);
    expect(error).toMatchObject({
      status: 401,
      message: 'No autenticado',
      problem: { type: 'urn:pos-agil:problem:unauthenticated' },
    });
  });

  it('da la misma forma a un error que no es un problema, como los de /api/auth', async () => {
    const api = createApiClient({
      baseUrl: server.url,
      fetch: async () => Response.json({ message: 'Invalid email or password' }, { status: 401 }),
    });

    const call = api.POST('/api/auth/sign-in/email', { body: { email: 'a@pos.test', password: 'x' } });

    await expect(unwrap(call)).rejects.toMatchObject({
      status: 401,
      problem: { type: 'about:blank', status: 401, detail: 'Invalid email or password' },
    });
  });

  it('envía la cookie que llega por una promesa, como la del cliente de Expo', async () => {
    let sent: string | null = null;
    const api = createApiClient({
      baseUrl: server.url,
      getCookie: async () => 'pos-api.session_token=abc',
      fetch: async (request) => {
        sent = request.headers.get('cookie');
        return Response.json({ status: 'ok' });
      },
    });

    await unwrap(api.GET('/api/v1/health'));

    expect(sent).toBe('pos-api.session_token=abc');
  });

  it('envía la Idempotency-Key de una escritura como encabezado', async () => {
    let sent: string | null = null;
    const api = createApiClient({
      baseUrl: server.url,
      fetch: async (request) => {
        sent = request.headers.get('idempotency-key');
        return Response.json({}, { status: 201 });
      },
    });
    const key = newIdempotencyKey();

    await api.POST('/api/v1/shifts', {
      params: { header: { 'Idempotency-Key': key } },
      body: { cashRegisterId: '0196f3a0-0000-7000-8000-000000000000', base: 0 },
    });

    expect(sent).toBe(key);
  });

  it('newIdempotencyKey da un UUID nuevo en cada llamada', () => {
    const keys = new Set(Array.from({ length: 50 }, () => newIdempotencyKey()));

    expect(keys.size).toBe(50);
    for (const key of keys) expect(key).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});
