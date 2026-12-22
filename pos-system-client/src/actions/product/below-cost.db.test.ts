import { request } from '../../../test/request-headers';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { auth } from '../../../test/api-auth';
import { getProducts } from './products.actions';
import { ownerDb } from '../../../test/db-clients';

const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid');
if (process.env.NODE_ENV !== 'test' || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
  throw new Error('test:db solo corre con NODE_ENV=test contra una base local descartable');
}

const db = ownerDb();
const BASE_URL = process.env.BETTER_AUTH_URL ?? 'http://localhost:3000';
const TAG = `ci-657-${Date.now()}`;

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
  const rows: [string, number, number, boolean][] = [
    ['pierde poco', 1000, 900, true],
    ['pierde mucho', 5000, 1000, true],
    ['sin pérdida', 1000, 1000, true],
    ['sin costo', 0, 500, true],
    ['inactivo', 9000, 100, false],
  ];
  await db.product.createMany({
    data: rows.map(([name, costPrice, salePrice, isActive]) => ({
      organizationId,
      name: `${TAG} ${name}`,
      costPrice,
      salePrice,
      isActive,
    })),
  });
});

after(async () => {
  await db.product.deleteMany({ where: { name: { startsWith: TAG } } });
  await db.$disconnect();
});

test('la lista de la web filtra por precio bajo el costo, los que más pierden primero', async () => {
  await signIn('propietario@pos.test', 'Propietario123!', '10.65.7.0.1');

  const result = await getProducts({ belowCost: true, search: TAG });

  assert.equal(result.status, 200);
  assert.deepEqual(
    result.data?.map((product) => product.name),
    [`${TAG} pierde mucho`, `${TAG} pierde poco`],
  );
});

test('el administrador no puede filtrar por precio bajo el costo', async () => {
  await signIn('administrador@pos.test', 'Administrador123!', '10.65.7.0.2');

  const result = await getProducts({ belowCost: true, search: TAG });

  assert.equal(result.status, 403);
  assert.equal(result.data, null);
});
