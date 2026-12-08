// First: replaces `next/headers` before the actions load.
import { request } from '../../../test/request-headers';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { auth } from '@/lib/auth/better-auth';
import { createProduct } from './products.actions';
import { ownerDb } from '../../../test/db-clients';

/**
 * #239: two simultaneous saves of the same code pass the previous check, so the
 * unique index rejects one of them. The message must still name the code
 * (`pnpm test:db`; only `next/headers` is replaced).
 */
const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid');
if (process.env.NODE_ENV !== 'test' || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
  throw new Error('test:db solo corre con NODE_ENV=test contra una base local descartable');
}

const db = ownerDb();
const BASE_URL = process.env.BETTER_AUTH_URL ?? 'http://localhost:3000';
const TAG = `ci-239-${Date.now()}`;

before(async () => {
  const res = await auth.handler(
    new Request(`${BASE_URL}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: { origin: BASE_URL, 'content-type': 'application/json', 'x-forwarded-for': '10.239.0.1' },
      body: JSON.stringify({ email: 'propietario@pos.test', password: 'Propietario123!' }),
    }),
  );
  assert.equal(res.status, 200);
  request.headers = new Headers({ cookie: res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ') });
});

after(async () => {
  await db.product.deleteMany({ where: { name: { startsWith: TAG } } });
  await db.$disconnect();
});

const cases = [
  ['sku', 'Ya existe un producto con ese SKU'],
  ['barcode', 'Ya existe un producto con ese código de barras'],
] as const;

for (const [field, message] of cases) {
  test(`dos altas simultáneas con el mismo ${field}: una se crea y la otra lo explica`, async () => {
    // Several rounds: each pair may or may not overlap inside the database.
    for (let round = 0; round < 5; round++) {
      const create = (n: number) =>
        createProduct({
          name: `${TAG} ${field} ${round} ${n}`,
          [field]: `${TAG}-${field}-${round}`,
          costPrice: 1,
          salePrice: 2,
          minStock: 0,
        });
      const results = await Promise.all([create(1), create(2)]);

      assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
      assert.ok(results.find((r) => r.status === 409)?.message.startsWith(message));
    }
  });
}
