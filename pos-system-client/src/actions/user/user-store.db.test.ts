// First: replaces `next/headers` before the actions load.
import { request } from '../../../test/request-headers';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { auth } from '@/lib/auth/better-auth';
import { updateUser } from './user.actions';
import { ownerDb } from '../../../test/db-clients';

/**
 * #410: an administrator is never left without a store. Runs the real server
 * action against the migrated and seeded throwaway database; only
 * `next/headers` is replaced (`pnpm test:db`).
 */
const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid');
if (process.env.NODE_ENV !== 'test' || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
  throw new Error('test:db solo corre con NODE_ENV=test contra una base local descartable');
}

const db = ownerDb();
const BASE_URL = process.env.BETTER_AUTH_URL ?? 'http://localhost:3000';

const signIn = async (email: string, password: string) => {
  const res = await auth.handler(
    new Request(`${BASE_URL}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: { origin: BASE_URL, 'content-type': 'application/json', 'x-forwarded-for': '10.41.0.1' },
      body: JSON.stringify({ email, password }),
    }),
  );
  assert.equal(res.status, 200);
  return res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
};

const adminMembership = () =>
  db.membership.findFirstOrThrow({ where: { user: { email: 'administrador@pos.test' }, deletedAt: null } });

before(async () => {
  request.headers = new Headers({ cookie: await signIn('propietario@pos.test', 'Propietario123!') });
});

after(async () => {
  await db.$disconnect();
});

// '' is what an empty select sends.
for (const storeId of [null, '']) {
  test(`#410: dejar a un administrador sin tienda (${JSON.stringify(storeId)}) responde 400 y no la cambia`, async () => {
    const { userId, defaultStoreId } = await adminMembership();
    assert.ok(defaultStoreId);

    const result = await updateUser(userId, { storeId });

    assert.equal(result.status, 400, result.message);
    assert.equal(result.message, 'Un administrador no puede quedar sin tienda');
    assert.equal((await adminMembership()).defaultStoreId, defaultStoreId);
  });
}
