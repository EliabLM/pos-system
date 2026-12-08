import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { Prisma } from '@/generated/prisma/client';
import { normalizeNit } from '@/lib/nit';
import { ownerDb } from '../../../test/db-clients';

/**
 * CC-POS-24: el índice único parcial `organizations_nit_key` contra PostgreSQL
 * real (`pnpm test:db`). Crea sus propios negocios y los borra al final.
 */
const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid');
if (process.env.NODE_ENV !== 'test' || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
  throw new Error('test:db solo corre con NODE_ENV=test contra una base local descartable');
}

const db = ownerDb();
const TAG = `CC-24-${Date.now()}`;
// NIT único de esta corrida, para no chocar con la base del seed ni con otras pruebas.
const NIT = `9${String(Date.now()).slice(-8)}-1`;
const formatted = `${NIT.slice(0, 1)}.${NIT.slice(1, 4)}.${NIT.slice(4, 8)}${NIT.slice(8)}`;
const created: string[] = [];

const newOrg = async (suffix: string, nit: string | null) => {
  const org = await db.organization.create({
    data: { name: `${TAG}-${suffix}`, email: `${TAG}-${suffix}@pos.test`, nit },
  });
  created.push(org.id);
  return org;
};

after(async () => {
  await db.organization.deleteMany({ where: { id: { in: created } } });
  await db.$disconnect();
});

test('el formateado y el normalizado son el mismo NIT para el índice', async () => {
  assert.equal(normalizeNit(formatted), NIT);
  await newOrg('first', normalizeNit(formatted));
  await assert.rejects(
    () => newOrg('second', normalizeNit(NIT)),
    (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002',
  );
});

test('dos altas simultáneas con el mismo NIT: solo una queda guardada', async () => {
  const nit = `8${NIT.slice(1)}`;
  const results = await Promise.allSettled([newOrg('race-a', nit), newOrg('race-b', nit)]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  const rejected = results.find((r) => r.status === 'rejected');
  assert.ok(rejected && rejected.status === 'rejected');
  assert.ok(rejected.reason instanceof Prisma.PrismaClientKnownRequestError);
  assert.equal(rejected.reason.code, 'P2002');
  assert.equal(await db.organization.count({ where: { nit, isDeleted: false } }), 1);
});

test('un negocio borrado no bloquea su NIT para uno nuevo', async () => {
  const nit = `7${NIT.slice(1)}`;
  const old = await newOrg('old', nit);
  await db.organization.update({ where: { id: old.id }, data: { isDeleted: true, deletedAt: new Date() } });
  const fresh = await newOrg('fresh', nit);
  assert.ok(fresh.id);
  // El borrado por solo una de las dos marcas también libera el NIT.
  await db.organization.update({ where: { id: fresh.id }, data: { isDeleted: true } });
  assert.ok((await newOrg('fresh-2', nit)).id);
});

test('los NIT vacíos no cuentan: varios negocios sin NIT conviven', async () => {
  await newOrg('none-a', null);
  await newOrg('none-b', null);
});
