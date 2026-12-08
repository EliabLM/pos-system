import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWithMocks } from './load-with-mocks.mjs';

// #239: with the driver adapter, node-postgres owns the pool. It ignores the
// URL parameters that Prisma 6 read and has other defaults.
const { poolConfig } = await loadWithMocks('../packages/core/src/adapters/prisma/pg-pool-config.ts', {});

const URL_BASE = 'postgresql://pos_app:secret@db:5432/pos';

test('por defecto espera 10 s por una conexión, la guarda 5 min, usa UTC y no retiene el proceso', () => {
  assert.deepEqual(poolConfig(URL_BASE), {
    pool: {
      connectionString: URL_BASE,
      connectionTimeoutMillis: 10_000,
      idleTimeoutMillis: 300_000,
      allowExitOnIdle: true,
      options: '-c TimeZone=UTC',
    },
    schema: undefined,
  });
});

test('respeta connection_limit, pool_timeout y schema de la URL', () => {
  const { pool, schema } = poolConfig(`${URL_BASE}?connection_limit=3&pool_timeout=20&schema=ventas`);
  assert.equal(pool.max, 3);
  assert.equal(pool.connectionTimeoutMillis, 20_000);
  assert.equal(schema, 'ventas');
});

test('pool_timeout=0 sigue siendo esperar sin límite', () => {
  assert.equal(poolConfig(`${URL_BASE}?pool_timeout=0`).pool.connectionTimeoutMillis, 0);
});

test('sin URL no falla al importar (next build no tiene base)', () => {
  assert.equal(poolConfig(undefined).pool.connectionString, undefined);
});
