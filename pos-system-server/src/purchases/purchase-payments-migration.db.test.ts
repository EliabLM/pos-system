import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { createTenantFixtures, type Tenant } from '../test/fixtures.js';

const MIGRATION = new URL('../../prisma/migrations/20261224120000_supplier_payments/migration.sql', import.meta.url);

const statements = (sql: string) =>
  sql
    .split(/;\s*$/m)
    .map((statement) => statement.trim())
    .filter(Boolean);

class Rollback extends Error {}

describe('migración de los pagos a proveedor sobre compras que ya existían', () => {
  const app = createApp();
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let tenant: Tenant;
  let supplierId: string;

  beforeAll(async () => {
    tenant = await fixtures.createTenant('migracion');
    supplierId = (await db.supplier.create({ data: { organizationId: tenant.organization.id, name: 'Calzado del Valle' } })).id;
  });
  afterAll(async () => {
    await db.supplier.deleteMany({ where: { organizationId: tenant.organization.id } });
    await fixtures.cleanUp();
  });

  it('deja las recibidas sin datos de pago, las pendientes y canceladas siguen la regla nueva, y no crea pagos', async () => {
    let seen: { purchase_number: string; status: string; payments_tracked: boolean }[] = [];
    let payments = -1;

    await expect(
      db.$transaction(async (tx) => {
        await tx.$executeRawUnsafe('DROP TABLE "supplier_payments"');
        await tx.$executeRawUnsafe('ALTER TABLE "purchases" DROP COLUMN "payments_tracked"');
        for (const [number, status] of [
          ['MIG-0001', 'RECEIVED'],
          ['MIG-0002', 'PENDING'],
          ['MIG-0003', 'CANCELLED'],
        ] as const) {
          await tx.$executeRaw`
            INSERT INTO "purchases" ("organization_id", "supplier_id", "purchase_number", "total", "status", "updated_at")
            VALUES (${tenant.organization.id}::uuid, ${supplierId}::uuid, ${number}, 3400000, ${status}::"purchase_status", now())`;
        }

        for (const statement of statements(readFileSync(MIGRATION, 'utf8'))) await tx.$executeRawUnsafe(statement);

        seen = await tx.$queryRaw`
          SELECT "purchase_number", "status"::text AS status, "payments_tracked" FROM "purchases"
          WHERE "organization_id" = ${tenant.organization.id}::uuid ORDER BY "purchase_number"`;
        const [row] = await tx.$queryRaw<{ count: number }[]>`SELECT count(*)::int AS count FROM "supplier_payments"`;
        payments = row?.count ?? -1;
        throw new Rollback();
      }),
    ).rejects.toBeInstanceOf(Rollback);

    expect(seen).toEqual([
      { purchase_number: 'MIG-0001', status: 'RECEIVED', payments_tracked: false },
      { purchase_number: 'MIG-0002', status: 'PENDING', payments_tracked: true },
      { purchase_number: 'MIG-0003', status: 'CANCELLED', payments_tracked: true },
    ]);
    expect(payments).toBe(0);
  });
});
