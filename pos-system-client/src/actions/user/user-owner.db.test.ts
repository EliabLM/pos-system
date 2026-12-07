import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { auth } from '@/lib/auth/better-auth';
import {
  deleteUser,
  restoreUser,
  softDeleteUser,
  toggleUserStatus,
  updateUser,
  updateUserRole,
} from './user.actions';
import { ownerDb } from '../../../test/db-clients';

/**
 * #193: an owner does not change the role of, deactivate or remove another owner
 * of the organization. Runs the real server actions against the migrated and
 * seeded throwaway database; only `next/headers` is replaced (`pnpm test:db`).
 */
const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid');
if (process.env.NODE_ENV !== 'test' || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
  throw new Error('test:db solo corre con NODE_ENV=test contra una base local descartable');
}

let requestHeaders = new Headers();
// eslint-disable-next-line @typescript-eslint/no-require-imports
const nextHeaders = require('next/headers') as { headers: () => Promise<Headers> };
nextHeaders.headers = async () => requestHeaders;

const db = ownerDb();
const BASE_URL = process.env.BETTER_AUTH_URL ?? 'http://localhost:3000';
const EMAIL = `ci-193-${Date.now()}@pos.test`;
let userId: string;
let organizationId: string;

const signIn = async (email: string, password: string) => {
  const res = await auth.handler(
    new Request(`${BASE_URL}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: { origin: BASE_URL, 'content-type': 'application/json', 'x-forwarded-for': '10.193.0.1' },
      body: JSON.stringify({ email, password }),
    }),
  );
  assert.equal(res.status, 200);
  return res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
};

const membership = () => db.membership.findFirstOrThrow({ where: { userId, organizationId } });

/** Everything the rule protects, to compare before and after a rejected call. */
const snapshot = async () => {
  const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
  const { role, status, deletedAt } = await membership();
  return {
    email: user.email,
    isActive: user.isActive,
    isDeleted: user.isDeleted,
    role,
    status,
    deletedAt,
    audits: await db.auditLog.count({ where: { targetId: userId } }),
  };
};

/** A second owner of the demo organization. */
before(async () => {
  requestHeaders = new Headers({ cookie: await signIn('propietario@pos.test', 'Propietario123!') });
  const owner = await db.membership.findFirstOrThrow({
    where: { user: { email: 'propietario@pos.test' }, deletedAt: null },
  });
  organizationId = owner.organizationId;
  const user = await db.user.create({ data: { name: 'Socio 193', email: EMAIL } });
  userId = user.id;
  await db.membership.create({ data: { userId, organizationId, role: 'OWNER', status: 'ACTIVE' } });
});

after(async () => {
  await db.auditLog.deleteMany({ where: { targetId: userId } });
  await db.user.deleteMany({ where: { id: userId } });
  await db.$disconnect();
});

const forbidden: Array<[string, () => Promise<{ status: number; message: string }>]> = [
  ['updateUserRole', () => updateUserRole(userId, 'ADMIN')],
  ['updateUser role', () => updateUser(userId, { role: 'ADMIN' })],
  ['toggleUserStatus', () => toggleUserStatus(userId, false)],
  ['updateUser isActive', () => updateUser(userId, { isActive: false })],
  ['updateUser email', () => updateUser(userId, { email: `otro-${EMAIL}` })],
  ['softDeleteUser', () => softDeleteUser(userId)],
  ['deleteUser', () => deleteUser(userId)],
];

for (const status of ['ACTIVE', 'REVOKED'] as const) {
  for (const [name, run] of forbidden) {
    test(`#193: ${name} sobre otro propietario (${status}) responde 403 y no cambia nada`, async () => {
      await db.membership.updateMany({ where: { userId }, data: { status } });
      const before = await snapshot();
      const result = await run();
      assert.equal(result.status, 403, result.message);
      assert.deepEqual(await snapshot(), before);
    });
  }
}

test('#193: un propietario dado de baja tampoco se elimina definitivamente', async () => {
  await db.membership.updateMany({ where: { userId }, data: { status: 'ACTIVE', deletedAt: new Date() } });
  const result = await deleteUser(userId);
  assert.equal(result.status, 403, result.message);
  assert.equal(await db.user.count({ where: { id: userId } }), 1);
});

test('#193: restaurar, activar y editar los datos de otro propietario sigue permitido', async () => {
  for (const result of [
    await restoreUser(userId),
    await toggleUserStatus(userId, true),
    await updateUser(userId, { name: 'Socio Editado', email: EMAIL, role: 'OWNER', isActive: true }),
    await updateUserRole(userId, 'OWNER'),
  ]) {
    assert.equal(result.status, 200, result.message);
  }
  assert.equal((await membership()).role, 'OWNER');
});
