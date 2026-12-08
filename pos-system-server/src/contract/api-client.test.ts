import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ApiClientError, createApiClient, unwrap } from '@pos/api-client';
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
});
