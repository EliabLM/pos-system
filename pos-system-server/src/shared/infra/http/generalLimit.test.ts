import { describe, expect, it } from 'vitest';
import express from 'express';
import request from 'supertest';
import { ANONYMOUS_LIMIT, PERSON_LIMIT, createGeneralLimit } from './generalLimit.js';

const LIMIT = 5;
const sessions = new Map([
  ['valid-a', 'user-a'],
  ['valid-b', 'user-b'],
]);

function build(readSession?: (token: string | undefined) => Promise<string | null>, options: { userLimit?: number } = {}) {
  const app = express();
  app.set('trust proxy', 1);
  app.use(
    createGeneralLimit({
      limit: LIMIT,
      userLimit: options.userLimit ?? LIMIT,
      windowMs: 60_000,
      skip: (req) => req.path === '/free',
      readSession: async (headers) => {
        const token = headers['x-token'];
        const value = typeof token === 'string' ? token : undefined;
        if (readSession) {
          const userId = await readSession(value);
          return userId ? { userId } : null;
        }
        const userId = value ? sessions.get(value) : undefined;
        return userId ? { userId } : null;
      },
    }),
  );
  app.get('/free', (_req, res) => void res.json({}));
  app.get('/thing', (_req, res) => void res.json({}));
  return app;
}

const send = (app: express.Express, ip: string, token?: string) =>
  request(app)
    .get('/thing')
    .set({ 'x-forwarded-for': ip, ...(token ? { 'x-token': token } : {}) });

async function burst(app: express.Express, ip: string, times: number, token?: string) {
  const statuses: number[] = [];
  for (let i = 0; i < times; i++) statuses.push((await send(app, ip, token)).status);
  return statuses;
}

describe('límite general de la API', () => {
  it('dos sesiones desde la misma IP superan juntas el tope de una sin 429', async () => {
    const app = build();

    const a = await burst(app, '203.0.113.1', LIMIT, 'valid-a');
    const b = await burst(app, '203.0.113.1', LIMIT, 'valid-b');

    expect([...a, ...b]).toEqual(Array(LIMIT * 2).fill(200));
    expect((await send(app, '203.0.113.1', 'valid-a')).status).toBe(429);
    expect((await send(app, '203.0.113.1', 'valid-b')).status).toBe(429);
  });

  it('la misma sesión cuenta junta aunque cambie la IP o las cabeceras', async () => {
    const app = build();

    await burst(app, '203.0.113.2', LIMIT, 'valid-a');

    const res = await request(app)
      .get('/thing')
      .set({ 'x-forwarded-for': '198.51.100.9, 203.0.113.3', 'x-real-ip': '192.0.2.1', 'x-token': 'valid-a' });
    expect(res.status).toBe(429);
  });

  it('una sesión con el tope lleno no gasta ni se frena por el de la IP', async () => {
    const app = build();

    await burst(app, '203.0.113.4', LIMIT);

    expect((await send(app, '203.0.113.4')).status).toBe(429);
    expect((await send(app, '203.0.113.4', 'valid-a')).status).toBe(200);
    await burst(app, '203.0.113.4', LIMIT, 'valid-a');
    expect((await send(app, '203.0.113.5')).status).toBe(200);
  });

  it('sin sesión válida cuenta por IP y una sesión inventada no abre otro tope', async () => {
    const app = build();
    const statuses: number[] = [];
    for (let i = 0; i < LIMIT + 1; i++) statuses.push((await send(app, '203.0.113.6', `inventada-${i}`)).status);

    expect(statuses).toEqual([...Array(LIMIT).fill(200), 429]);
    expect((await send(app, '203.0.113.7', 'inventada-0')).status).toBe(200);
  });

  it('si no se puede leer la sesión cuenta por IP', async () => {
    const app = build(async () => {
      throw new Error('base caída');
    });

    const statuses = await burst(app, '203.0.113.8', LIMIT + 1, 'valid-a');

    expect(statuses).toEqual([...Array(LIMIT).fill(200), 429]);
  });

  it('responde 429 en formato RFC 9457 y se salta lo que se le indica', async () => {
    const app = build();
    await burst(app, '203.0.113.9', LIMIT, 'valid-a');

    const limited = await send(app, '203.0.113.9', 'valid-a');
    expect(limited.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(limited.body).toMatchObject({ type: 'urn:pos-agil:problem:rate-limited', status: 429 });
    expect((await request(app).get('/free').set({ 'x-forwarded-for': '203.0.113.9', 'x-token': 'valid-a' })).status).toBe(200);
  });

  it('una persona con sesión tiene un tope mayor que quien no la trae', async () => {
    const app = build(undefined, { userLimit: LIMIT * 3 });

    const person = await burst(app, '203.0.113.10', LIMIT * 3, 'valid-a');
    const anonymous = await burst(app, '203.0.113.11', LIMIT + 1);

    expect(person).toEqual(Array(LIMIT * 3).fill(200));
    expect((await send(app, '203.0.113.10', 'valid-a')).status).toBe(429);
    expect(anonymous).toEqual([...Array(LIMIT).fill(200), 429]);
  });

  it('por defecto una persona tiene 1000 por minuto y sin sesión 300', () => {
    expect(PERSON_LIMIT).toBe(1000);
    expect(ANONYMOUS_LIMIT).toBe(300);
  });
});
