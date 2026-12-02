import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { createApp } from './app.js';
import { createDatabaseCheck } from './shared/infra/db/pg.js';

const dbUp = async () => undefined;
const dbDown = async () => {
  throw new Error('connect ECONNREFUSED 127.0.0.1:5432');
};

describe('Express app wiring', () => {
  const app = createApp({ checkDatabase: dbUp });

  it('GET /api/v1/health → 200 { status: "ok" }', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('GET /api/v1/ready → 200 { status: "ready" } cuando la BD responde', async () => {
    const res = await request(app).get('/api/v1/ready');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ready' });
  });

  it('GET /api/v1/ready → 503 { status: "unavailable" } cuando la BD no responde', async () => {
    const res = await request(createApp({ checkDatabase: dbDown })).get('/api/v1/ready');
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ status: 'unavailable' });
    expect(JSON.stringify(res.body)).not.toContain('ECONNREFUSED');
  });

  it('unknown route → 404 with the standard error shape', async () => {
    const res = await request(app).get('/api/v1/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      error: { code: 'NOT_FOUND', message: 'Route not found' },
    });
  });
});

describe('comprobación de readiness contra la BD', () => {
  it('sin DATABASE_URL falla en vez de fingir que está lista', async () => {
    await expect(createDatabaseCheck(undefined)()).rejects.toThrow(/DATABASE_URL/);
  });

  it('con un puerto cerrado falla (SELECT 1 no llega a Postgres)', async () => {
    // 127.0.0.1:1 (puerto sin servicio) → conexión rechazada en milisegundos.
    const check = createDatabaseCheck('postgresql://pos:pos@127.0.0.1:1/pos', 1000);
    await expect(check()).rejects.toThrow();
  });
});
