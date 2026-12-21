import { request } from '../../../test/request-headers';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { auth } from '@/lib/auth/better-auth';
import { getBelowCost } from './get-below-cost';
import { ownerDb } from '../../../test/db-clients';

const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid');
if (process.env.NODE_ENV !== 'test' || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
  throw new Error('test:db solo corre con NODE_ENV=test contra una base local descartable');
}

const db = ownerDb();
const BASE_URL = process.env.BETTER_AUTH_URL ?? 'http://localhost:3000';
const TAG = `ci-658-${Date.now()}`;

async function signIn(email: string, password: string, ip: string) {
  const res = await auth.handler(
    new Request(`${BASE_URL}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: { origin: BASE_URL, 'content-type': 'application/json', 'x-forwarded-for': ip },
      body: JSON.stringify({ email, password }),
    }),
  );
  assert.equal(res.status, 200);
  request.headers = new Headers({ cookie: res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ') });
}

before(async () => {
  const { organizationId } = await db.membership.findFirstOrThrow({
    where: { user: { email: 'propietario@pos.test' } },
    select: { organizationId: true },
  });
  await db.product.createMany({
    data: [1, 2, 3, 4, 5, 6].map((loss) => ({
      organizationId,
      name: `${TAG} pierde ${loss}`,
      costPrice: 1_000_000 + loss * 100,
      salePrice: 1_000_000,
    })),
  });
});

after(async () => {
  await db.product.deleteMany({ where: { name: { startsWith: TAG } } });
  await db.$disconnect();
});

test('el Panel recibe los 5 que más pierden y cuántos hay en total', async () => {
  await signIn('propietario@pos.test', 'Propietario123!', '10.65.8.0.1');

  const result = await getBelowCost();

  assert.equal(result.status, 200);
  assert.ok(result.data);
  assert.ok(result.data.total >= 6);
  assert.deepEqual(
    result.data.products.map((product) => [product.name, product.lossPerUnit]),
    [6, 5, 4, 3, 2].map((loss) => [`${TAG} pierde ${loss}`, loss * 100]),
  );
});

test('el administrador no recibe productos bajo el costo', async () => {
  await signIn('administrador@pos.test', 'Administrador123!', '10.65.8.0.2');

  const result = await getBelowCost();

  assert.equal(result.status, 403);
  assert.equal(result.data, null);
});
