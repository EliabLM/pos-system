import { describe, it, expect, vi, afterEach } from 'vitest';
import { Pool } from 'pg';
import request from 'supertest';
import { createApp } from './app.js';
import { createDatabaseCheck } from './shared/infra/db/pg.js';
import { assertMatchesContract, readContract } from './test/contract.js';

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
    assertMatchesContract(await readContract(app), res, 'get', '/api/v1/health');
  });

  it('GET /api/v1/ready → 200 { status: "ready" } cuando la BD responde', async () => {
    const res = await request(app).get('/api/v1/ready');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ready' });
    assertMatchesContract(await readContract(app), res, 'get', '/api/v1/ready');
  });

  it('GET /api/v1/ready → 503 { status: "unavailable" } cuando la BD no responde', async () => {
    const res = await request(createApp({ checkDatabase: dbDown })).get('/api/v1/ready');
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ status: 'unavailable' });
    expect(JSON.stringify(res.body)).not.toContain('ECONNREFUSED');
    assertMatchesContract(await readContract(app), res, 'get', '/api/v1/ready');
  });

  it('ruta desconocida → 404 en formato RFC 9457', async () => {
    const res = await request(app).get('/api/v1/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(res.body).toEqual({
      type: 'urn:pos-agil:problem:not-found',
      title: 'No encontrado',
      status: 404,
      detail: 'La ruta no existe',
    });
  });

  it('cuerpo que no es JSON → 400 en formato RFC 9457', async () => {
    const res = await request(app).post('/api/v1/me').set('content-type', 'application/json').send('{"a":');
    expect(res.status).toBe(400);
    expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(res.body).toEqual({
      type: 'urn:pos-agil:problem:bad-request',
      title: 'Petición inválida',
      status: 400,
      detail: 'No se pudo leer la petición',
    });
  });
});

describe('comprobación de readiness contra la BD', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('varias comprobaciones seguidas dejan un solo listener de error en el pool', async () => {
    const pools: Pool[] = [];
    vi.spyOn(Pool.prototype, 'query').mockImplementation(function (this: Pool) {
      pools.push(this);
      return Promise.resolve();
    });
    const check = createDatabaseCheck('postgresql://pos:pos@127.0.0.1:1/pos');

    await check();
    await check();
    await check();

    const [pool] = pools;
    expect(pool!.listenerCount('error')).toBe(1);
    expect(() => pool!.emit('error', new Error('conexión inactiva perdida'))).not.toThrow();
  });

  it('sin DATABASE_URL falla en vez de fingir que está lista', async () => {
    await expect(createDatabaseCheck(undefined)()).rejects.toThrow(/DATABASE_URL/);
  });

  it('con un puerto cerrado falla (SELECT 1 no llega a Postgres)', async () => {
    // 127.0.0.1:1 (puerto sin servicio) → conexión rechazada en milisegundos.
    const check = createDatabaseCheck('postgresql://pos:pos@127.0.0.1:1/pos', 1000);
    await expect(check()).rejects.toThrow();
  });
});
