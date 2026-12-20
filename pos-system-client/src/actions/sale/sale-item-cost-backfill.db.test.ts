import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, test } from 'node:test';
import { ownerDb } from '../../../test/db-clients';

const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid');
if (process.env.NODE_ENV !== 'test' || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
  throw new Error('test:db solo corre con NODE_ENV=test contra una base local descartable');
}

const db = ownerDb();
after(() => db.$disconnect());

const MIGRATION = new URL(
  '../../../../pos-system-server/prisma/migrations/20261220000000_sale_items_unit_cost/migration.sql',
  import.meta.url,
);

function migrationStatements(): string[] {
  return readFileSync(MIGRATION, 'utf8')
    .split(';')
    .map((statement) => statement.trim())
    .filter((statement) => statement !== '' && !/^(BEGIN|COMMIT)$/i.test(statement));
}

class Rollback extends Error {}

interface BackfillResult {
  withoutCost: number;
  alreadyFrozen: number;
  nullable: string;
  triggersEnabled: boolean;
}

test('#597: la migración da a las líneas sin costo el costo actual de su producto, también en turnos cerrados, y repetirla no cambia nada', async () => {
  const tag = `ci-597-backfill-${Date.now()}`;
  const result = await db
    .$transaction(
      async (tx) => {
        await tx.$executeRawUnsafe('ALTER TABLE "sale_items" ALTER COLUMN "unit_cost" DROP NOT NULL');
        const organization = await tx.organization.create({ data: { name: `${tag} org`, email: `${tag}@pos.test` } });
        const organizationId = organization.id;
        const user = await tx.user.create({ data: { name: 'Cajera', email: `${tag}-user@pos.test` } });
        const store = await tx.store.create({ data: { organizationId, name: tag, address: 'Calle 597' } });
        const register = await tx.cashRegister.create({ data: { organizationId, storeId: store.id, name: 'Caja' } });
        const shift = await tx.cashShift.create({
          data: { organizationId, cashRegisterId: register.id, openedById: user.id, base: 0 },
        });
        const seller = await tx.seller.create({ data: { organizationId, name: 'Vendedora' } });
        const product = await tx.product.create({
          data: { organizationId, name: 'Arroz', costPrice: 777.7, salePrice: 1_000, currentStock: 10 },
        });
        const sale = await tx.sale.create({
          data: {
            organizationId,
            storeId: store.id,
            shiftId: shift.id,
            userId: user.id,
            sellerId: seller.id,
            saleNumber: `${tag}-1`,
            subtotal: 2_000,
            total: 2_000,
          },
        });
        const insertLine = (unitCost: number | null) =>
          tx.$queryRaw<{ id: string }[]>`
            INSERT INTO sale_items (sale_id, product_id, quantity, unit_price, unit_cost, subtotal, updated_at)
            VALUES (${sale.id}::uuid, ${product.id}::uuid, 1, 1000, ${unitCost}::numeric, 1000, now())
            RETURNING id::text AS id`;
        const [withoutCost] = await insertLine(null);
        const [alreadyFrozen] = await insertLine(5);
        await tx.cashShift.update({
          where: { id: shift.id },
          data: { status: 'CLOSED', closedAt: new Date(), closedById: user.id },
        });

        for (let run = 0; run < 2; run += 1) {
          for (const statement of migrationStatements()) await tx.$executeRawUnsafe(statement);
        }

        const costs = await tx.$queryRaw<{ id: string; unit_cost: string }[]>`
          SELECT id::text AS id, unit_cost::text AS unit_cost FROM sale_items WHERE sale_id = ${sale.id}::uuid`;
        const [column] = await tx.$queryRaw<{ is_nullable: string }[]>`
          SELECT is_nullable FROM information_schema.columns
          WHERE table_name = 'sale_items' AND column_name = 'unit_cost'`;
        const [triggers] = await tx.$queryRaw<{ enabled: boolean }[]>`
          SELECT bool_and(tgenabled = 'O') AS enabled FROM pg_trigger
          WHERE tgrelid = 'sale_items'::regclass AND NOT tgisinternal`;
        const costOf = (id: string | undefined) => Number(costs.find((row) => row.id === id)?.unit_cost);
        const value: BackfillResult = {
          withoutCost: costOf(withoutCost?.id),
          alreadyFrozen: costOf(alreadyFrozen?.id),
          nullable: column?.is_nullable ?? '',
          triggersEnabled: triggers?.enabled ?? false,
        };
        throw Object.assign(new Rollback(), { value });
      },
      { timeout: 30_000 },
    )
    .catch((error: unknown) => {
      if (error instanceof Rollback) return (error as Rollback & { value: BackfillResult }).value;
      throw error;
    });

  assert.deepEqual(result, { withoutCost: 777.7, alreadyFrozen: 5, nullable: 'NO', triggersEnabled: true });
});
