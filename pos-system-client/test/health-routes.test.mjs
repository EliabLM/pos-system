import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWithMocks } from './load-with-mocks.mjs';

// Las rutas de salud no pasan por el actor (ver PUBLIC en route-handlers-guard):
// las consulta el orquestador (Coolify/Docker), no un usuario. La de readiness
// sí toca la BD: SELECT 1 y 503 si no responde.
const NEXT_SERVER_MOCK =
  "export const NextResponse = { json: (body, init) => ({ body, status: init?.status ?? 200 }) };";

const withDb = (reply) =>
  loadWithMocks('src/app/api/ready/route.ts', {
    '@pos/core/db':
      reply === 'up'
        ? 'export const prisma = { $queryRaw: async () => { globalThis.__healthQueries++; return [{ "?column?": 1 }]; } };'
        : 'export const prisma = { $queryRaw: async () => { globalThis.__healthQueries++; throw new Error("connect ECONNREFUSED 127.0.0.1:5432"); } };',
    'next/server': NEXT_SERVER_MOCK,
  });

test('GET /api/health responde 200 sin tocar la BD (liveness)', async () => {
  globalThis.__healthQueries = 0;
  const { GET } = await loadWithMocks('src/app/api/health/route.ts', {
    'next/server': NEXT_SERVER_MOCK,
  });

  const res = await GET();

  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { status: 'ok' });
});

test('GET /api/ready responde 200 cuando la BD contesta SELECT 1', async () => {
  globalThis.__healthQueries = 0;
  const { GET } = await withDb('up');

  const res = await GET();

  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { status: 'ready' });
  assert.equal(globalThis.__healthQueries, 1, 'la readiness comprueba la BD');
});

test('GET /api/ready responde 503 cuando la BD no está disponible', async () => {
  globalThis.__healthQueries = 0;
  const { GET } = await withDb('down');

  const res = await GET();

  assert.equal(res.status, 503);
  assert.deepEqual(res.body, { status: 'unavailable' });
  assert.equal(globalThis.__healthQueries, 1);
  assert.equal(JSON.stringify(res.body).includes('ECONNREFUSED'), false, 'no filtra el error interno');
});
