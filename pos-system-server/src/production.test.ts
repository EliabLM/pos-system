import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from './app.js';

const checkDatabase = async () => undefined;

/** What Traefik does: the address it saw goes last in x-forwarded-for. */
const through = (ip: string, sentByClient?: string) => ({
  'x-forwarded-for': sentByClient ? `${sentByClient}, ${ip}` : ip,
});

const API_LIMIT = 300;

async function fillApiLimit(app: ReturnType<typeof createApp>, ip: string): Promise<void> {
  for (let sent = 0; sent < API_LIMIT; sent += 50) {
    await Promise.all(
      Array.from({ length: 50 }, () => request(app).get('/api/v1/openapi.json').set(through(ip))),
    );
  }
}

/** A sign-in without password: counts against the limit and reads no database. */
const attempt = (app: ReturnType<typeof createApp>, headers: Record<string, string>) =>
  request(app).post('/api/auth/sign-in/email').set(headers).send({ email: 'nadie@pos.test' });

describe('IP del cliente detrás del proxy', () => {
  const app = createApp({ checkDatabase });

  it('confía en un solo salto', () => {
    expect(app.get('trust proxy')).toBe(1);
  });

  it('sale de lo que añade el proxy, no de lo que mande el cliente antes', async () => {
    await fillApiLimit(app, '203.0.113.1');
    const get = (headers: Record<string, string>) => request(app).get('/api/v1/openapi.json').set(headers);

    expect((await get(through('203.0.113.1', '198.51.100.7'))).status).toBe(429);
    expect((await get({ ...through('203.0.113.1'), 'x-real-ip': '198.51.100.8' })).status).toBe(429);
    expect((await get(through('203.0.113.2'))).status).toBe(200);
  });

  it('cambiar x-real-ip o x-forwarded-for no da más de 5 intentos de inicio de sesión', async () => {
    const statuses: number[] = [];
    for (let i = 1; i <= 6; i++) {
      const res = await attempt(app, {
        ...through('203.0.113.10', `198.51.100.${i}`),
        'x-real-ip': `192.0.2.${i}`,
      });
      statuses.push(res.status);
    }

    expect(statuses).toEqual([400, 400, 400, 400, 400, 429]);
    expect((await attempt(app, through('203.0.113.11'))).status).toBe(400);
  });
});

describe('límite de peticiones de la API', () => {
  const app = createApp({ checkDatabase });
  const ip = '203.0.113.20';

  it('responde 429 en formato RFC 9457 sin afectar health, readiness ni /api/auth', async () => {
    await fillApiLimit(app, ip);

    const limited = await request(app).get('/api/v1/me').set(through(ip));
    expect(limited.status).toBe(429);
    expect(limited.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(limited.body).toMatchObject({ type: 'urn:pos-agil:problem:rate-limited', status: 429 });

    for (const path of ['/api/v1/health', '/api/v1/ready']) {
      expect((await request(app).get(path).set(through(ip))).status).toBe(200);
    }
    // /api/auth has Better Auth's own counters.
    expect((await attempt(app, through(ip))).status).toBe(400);
  });
});

describe('tamaño del cuerpo', () => {
  const app = createApp({ checkDatabase });
  const huge = JSON.stringify({ email: 'a'.repeat(200 * 1024) });
  const json = { 'content-type': 'application/json' };

  it('/api/v1 rechaza uno de más de 100 KB', async () => {
    const res = await request(app).post('/api/v1/me').set(json).send(huge);

    expect(res.status).toBe(413);
    expect(res.body).toMatchObject({ type: 'urn:pos-agil:problem:payload-too-large', status: 413 });
  });

  it('/api/auth también, con el formato de error de Better Auth', async () => {
    const res = await request(app)
      .post('/api/auth/sign-in/email')
      .set({ ...json, ...through('203.0.113.30') })
      .send(huge);

    expect(res.status).toBe(413);
    expect(res.body).toEqual({ message: 'La petición es demasiado grande' });
  });

  it('tampoco sirve declarar un content-type raro', async () => {
    const res = await request(app)
      .post('/api/auth/sign-in/email')
      .set({ 'content-type': 'nada', ...through('203.0.113.31') })
      .send(huge);

    expect(res.status).toBe(413);
  });

  it('un cierre de sesión sin cuerpo sigue entrando', async () => {
    const res = await request(app)
      .post('/api/auth/sign-out')
      .set({ ...json, ...through('203.0.113.32'), 'content-length': '0' });

    expect(res.status).toBe(200);
  });
});

describe('CORS', () => {
  const app = createApp({ checkDatabase });
  const foreign = { origin: 'https://otra.example', 'access-control-request-method': 'POST' };

  it('ningún origen de navegador recibe permiso, ni siquiera en el preflight', async () => {
    for (const res of [
      await request(app).get('/api/v1/health').set(foreign),
      await request(app).options('/api/v1/me').set(foreign),
      await request(app).options('/api/auth/sign-in/email').set(foreign),
    ]) {
      expect(res.headers['access-control-allow-origin']).toBeUndefined();
      expect(res.headers['access-control-allow-credentials']).toBeUndefined();
    }
  });
});
