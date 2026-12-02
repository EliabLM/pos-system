import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, test } from 'node:test';
import { PrismaClient } from '@/generated/prisma';

/**
 * #87: the migration's backfill creates the own seller only for usable
 * memberships (ACTIVE and not deleted), the same rule as
 * ACTIVE_MEMBERSHIP_WHERE. INVITED, REVOKED and deleted memberships get none.
 * Runs the migration's own INSERT on crafted rows inside a rolled-back
 * transaction.
 */
const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid');
if (process.env.NODE_ENV !== 'test' || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
  throw new Error('test:db solo corre con NODE_ENV=test contra una base local descartable');
}

const db = new PrismaClient();
after(() => db.$disconnect());

const MIGRATION = new URL(
  '../../../../pos-system-server/prisma/migrations/20261202000003_seller_accounts/migration.sql',
  import.meta.url,
);

function backfillStatement(): string {
  const sql = readFileSync(MIGRATION, 'utf8');
  const start = sql.indexOf('INSERT INTO "sellers"');
  assert.ok(start >= 0, 'la migración rellena el vendedor propio de las membresías');
  return sql.slice(start, sql.indexOf(';', start) + 1);
}

class Rollback extends Error {}

type BackfillResult = { linked: { userId: string; name: string }[]; activeUserId: string };

test('relleno: solo las membresías ACTIVE y no borradas generan vendedor propio', async () => {
  const tag = `ci-87-backfill-${Date.now()}`;
  const result = await db
    .$transaction(async (tx) => {
      const org = await tx.organization.create({ data: { name: `${tag} org`, email: `${tag}@pos.test` } });
      const active = await tx.user.create({ data: { name: 'Miembro Activo', email: `${tag}-active@pos.test` } });
      const invited = await tx.user.create({ data: { name: 'Miembro Invitado', email: `${tag}-invited@pos.test` } });
      const revoked = await tx.user.create({ data: { name: 'Miembro Revocado', email: `${tag}-revoked@pos.test` } });
      const deleted = await tx.user.create({ data: { name: 'Miembro Borrado', email: `${tag}-deleted@pos.test` } });

      for (const [userId, status, deletedAt] of [
        [active.id, 'ACTIVE', null],
        [invited.id, 'INVITED', null],
        [revoked.id, 'REVOKED', null],
        [deleted.id, 'ACTIVE', new Date()],
      ] as const) {
        await tx.membership.create({
          data: { userId, organizationId: org.id, role: 'ADMIN', status, deletedAt },
        });
      }

      await tx.$executeRawUnsafe(backfillStatement());

      const linked = await tx.seller.findMany({
        where: { organizationId: org.id },
        select: { userId: true, name: true },
      });
      const value: BackfillResult = {
        linked: linked.map((seller) => ({ userId: seller.userId ?? '', name: seller.name })),
        activeUserId: active.id,
      };
      throw Object.assign(new Rollback(), { value });
    })
    .catch((error: unknown) => {
      if (error instanceof Rollback) return (error as Rollback & { value: BackfillResult }).value;
      throw error;
    });

  assert.deepEqual(result.linked, [{ userId: result.activeUserId, name: 'Miembro Activo' }]);
});
