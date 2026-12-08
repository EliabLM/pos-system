import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { ownerDb } from '../../test/db-clients';

/**
 * #239: the stored instant does not depend on the time zone configured in
 * PostgreSQL. The driver adapter sends and reads dates without an offset, so the
 * application session must be in UTC (`pnpm test:db`).
 */
const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid');
if (process.env.NODE_ENV !== 'test' || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
  throw new Error('test:db solo corre con NODE_ENV=test contra una base local descartable');
}

const db = ownerDb();
const identifier = `ci-239-tz-${Date.now()}`;
const instant = new Date('2026-03-15T23:30:00.000Z');
const role = decodeURIComponent(url.username);

before(async () => {
  // Applies to the connections opened from here on.
  await db.$executeRawUnsafe(`ALTER ROLE "${role}" SET timezone TO 'America/Bogota'`);
});

after(async () => {
  await db.$executeRawUnsafe(`ALTER ROLE "${role}" RESET timezone`);
  await db.verification.deleteMany({ where: { identifier } });
  await db.$disconnect();
});

test('la app guarda y lee el mismo instante aunque la base no esté en UTC', async (t) => {
  // Imported after ALTER ROLE: its pool opens with the role's new default.
  const { systemDb } = await import('@pos/core/db');
  t.after(() => systemDb.$disconnect());

  const created = await systemDb.verification.create({ data: { identifier, value: 'x', expiresAt: instant } });
  const [stored] = await db.$queryRaw<{ epoch: number }[]>`
    SELECT extract(epoch FROM expires_at)::float8 AS epoch FROM verifications WHERE identifier = ${identifier}`;
  const read = await systemDb.verification.findUniqueOrThrow({ where: { id: created.id } });

  assert.equal(stored.epoch * 1000, instant.getTime(), 'instante guardado');
  assert.equal(read.expiresAt.toISOString(), instant.toISOString(), 'instante leído');
});
