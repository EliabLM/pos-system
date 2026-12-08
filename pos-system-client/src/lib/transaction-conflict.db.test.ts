import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { isTransactionConflict } from '@/actions/transaction-errors';
import { Prisma } from '@/generated/prisma/client';
import { ownerDb } from '../../test/db-clients';

/**
 * #239: a real PostgreSQL deadlock in a model query is still recognised as a
 * conflict (409, not 500) with the driver adapter (`pnpm test:db`).
 */
const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid');
if (process.env.NODE_ENV !== 'test' || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
  throw new Error('test:db solo corre con NODE_ENV=test contra una base local descartable');
}

const db = ownerDb();
const TAG = `ci-239-deadlock-${Date.now()}`;
let ids: [string, string];

before(async () => {
  const create = (n: number) =>
    db.verification.create({ data: { identifier: TAG, value: String(n), expiresAt: new Date() } });
  ids = [(await create(1)).id, (await create(2)).id];
});

after(async () => {
  await db.verification.deleteMany({ where: { identifier: TAG } });
  await db.$disconnect();
});

const lock = (tx: Prisma.TransactionClient, id: string) =>
  tx.verification.update({ where: { id }, data: { value: 'x' } });

test('un deadlock desde una consulta del modelo se reconoce como conflicto', async () => {
  let arrived = 0;
  let release: () => void = () => undefined;
  const bothLocked = new Promise<void>((resolve) => (release = resolve));
  // Each transaction locks one row, waits for the other and then asks for it.
  const run = (first: string, second: string) =>
    db.$transaction(async (tx) => {
      await lock(tx, first);
      if (++arrived === 2) release();
      await bothLocked;
      await lock(tx, second);
    });

  const results = await Promise.allSettled([run(ids[0], ids[1]), run(ids[1], ids[0])]);
  const failed = results.filter((r) => r.status === 'rejected');

  assert.equal(failed.length, 1);
  assert.ok(isTransactionConflict(failed[0].reason), String(failed[0].reason));
});
