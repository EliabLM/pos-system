import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWithMocks } from './load-with-mocks.mjs';

const NEXT_SERVER_MOCK =
  "export const NextResponse = { json: (body, init) => ({ body, status: init?.status ?? 200 }) };";

const withApi = (reply, env = { API_INTERNAL_URL: 'http://api.internal:3001' }) => {
  globalThis.__healthFetches = [];
  const previous = { ...process.env };
  delete process.env.API_INTERNAL_URL;
  Object.assign(process.env, env);
  globalThis.fetch = async (url) => {
    globalThis.__healthFetches.push(String(url));
    if (reply === 'down') throw new Error('connect ECONNREFUSED 10.0.0.2:3001');
    return { ok: reply === 'up' };
  };
  return {
    load: () => loadWithMocks('src/app/api/ready/route.ts', { 'next/server': NEXT_SERVER_MOCK }),
    restore: () => {
      process.env = previous;
    },
  };
};

test('GET /api/health responde 200 sin tocar la BD (liveness)', async () => {
  globalThis.__healthQueries = 0;
  const { GET } = await loadWithMocks('src/app/api/health/route.ts', {
    'next/server': NEXT_SERVER_MOCK,
  });

  const res = await GET();

  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { status: 'ok' });
});

test('GET /api/ready responde 200 cuando la API contesta su readiness, sin base de datos', async () => {
  const { load, restore } = withApi('up');
  const { GET } = await load();
  const res = await GET();
  restore();

  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { status: 'ready' });
  assert.deepEqual(globalThis.__healthFetches, ['http://api.internal:3001/api/v1/ready']);
});

test('GET /api/ready responde 503 cuando la API no está lista o no se alcanza, sin filtrar el error', async () => {
  for (const reply of ['notready', 'down']) {
    const { load, restore } = withApi(reply);
    const { GET } = await load();
    const res = await GET();
    restore();

    assert.equal(res.status, 503);
    assert.deepEqual(res.body, { status: 'unavailable' });
    assert.equal(JSON.stringify(res.body).includes('ECONNREFUSED'), false);
  }
});

test('GET /api/ready responde 503 si la web no sabe dónde está la API en producción', async () => {
  const { load, restore } = withApi('up', { NODE_ENV: 'production' });
  const { GET } = await load();
  const res = await GET();
  restore();

  assert.equal(res.status, 503);
  assert.deepEqual(globalThis.__healthFetches, []);
});
