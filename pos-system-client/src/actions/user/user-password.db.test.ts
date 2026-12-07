import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { PrismaClient } from '@/generated/prisma';
import { auth } from '@/lib/auth/better-auth';
import { updateUser } from './user.actions';

/**
 * #69: the OWNER's password change writes the Better Auth credential account
 * (`accounts.password`), with no database bridge from `users.password_hash`.
 * Runs the real server action against the migrated and seeded throwaway
 * database; only `next/headers` is replaced (`pnpm test:db`).
 */
const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid');
if (process.env.NODE_ENV !== 'test' || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
  throw new Error('test:db solo corre con NODE_ENV=test contra una base local descartable');
}

let requestHeaders = new Headers();
// eslint-disable-next-line @typescript-eslint/no-require-imports
const nextHeaders = require('next/headers') as { headers: () => Promise<Headers> };
nextHeaders.headers = async () => requestHeaders;

const db = new PrismaClient();
const BASE_URL = process.env.BETTER_AUTH_URL ?? 'http://localhost:3000';
const EMAIL = `ci-69-${Date.now()}@pos.test`;
const PASSWORD = 'Invitado#2026';
let userId: string;
let ip = 0;

async function call(path: string, body: unknown, cookie?: string) {
  const headers = new Headers({
    origin: BASE_URL,
    'content-type': 'application/json',
    'x-forwarded-for': `10.69.0.${++ip}`,
  });
  if (cookie) headers.set('cookie', cookie);
  const res = await auth.handler(
    new Request(`${BASE_URL}/api/auth${path}`, { method: 'POST', headers, body: JSON.stringify(body) }),
  );
  return { status: res.status, cookie: res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ') };
}

const signInStatus = async (password: string) => (await call('/sign-in/email', { email: EMAIL, password })).status;

/** A member who joined the demo organization by invitation (#20). */
before(async () => {
  const owner = await call('/sign-in/email', { email: 'propietario@pos.test', password: 'Propietario123!' });
  assert.equal(owner.status, 200);
  requestHeaders = new Headers({ cookie: owner.cookie });
  const invitation = await auth.api.createInvitation({
    headers: requestHeaders,
    body: { email: EMAIL, role: 'ADMIN' },
  });
  const invitee = await call('/sign-up/email', { name: 'Invitado 69', email: EMAIL, password: PASSWORD });
  assert.equal(invitee.status, 200);
  const accepted = await call('/organization/accept-invitation', { invitationId: invitation.id }, invitee.cookie);
  assert.equal(accepted.status, 200);
  userId = (await db.user.findFirstOrThrow({ where: { email: EMAIL } })).id;
});

after(async () => {
  await db.seller.deleteMany({ where: { userId } });
  await db.invitation.deleteMany({ where: { email: EMAIL } });
  await db.user.deleteMany({ where: { id: userId } });
  await db.$disconnect();
});

test('el propietario cambia la contraseña de un invitado y el login acepta solo la nueva', async () => {
  const result = await updateUser(userId, { password: 'Nueva#Clave2026' });
  assert.equal(result.status, 200, result.message);

  assert.equal(await signInStatus(PASSWORD), 401);
  assert.equal(await signInStatus('Nueva#Clave2026'), 200);
  const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
  assert.equal(user.passwordHash, null);
  assert.ok(user.passwordChangedAt);
  assert.equal(await db.account.count({ where: { userId, providerId: 'credential' } }), 1);
});

test('si el usuario no tenía cuenta credential, el cambio de contraseña la crea', async () => {
  await db.account.deleteMany({ where: { userId } });
  const result = await updateUser(userId, { password: 'Creada#Clave2026' });
  assert.equal(result.status, 200, result.message);
  assert.equal(await signInStatus('Creada#Clave2026'), 200);
});

test('la base ya no tiene el puente desde users.password_hash', async () => {
  const [bridge] = await db.$queryRaw<{ triggers: number; functions: number }[]>`
    SELECT
      (SELECT count(*)::int FROM pg_trigger WHERE tgname = 'users_sync_credential_account') AS triggers,
      (SELECT count(*)::int FROM pg_proc WHERE proname = 'sync_credential_account') AS functions`;
  assert.deepEqual(bridge, { triggers: 0, functions: 0 });
});
