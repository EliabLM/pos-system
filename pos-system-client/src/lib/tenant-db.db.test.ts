import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { prisma, systemDb } from '@/lib/db';
import { runAsTenant } from '@/lib/tenant-context';
import { ownerDb } from '../../test/db-clients';

/**
 * #26: tenant isolation enforced by PostgreSQL itself. DATABASE_URL must be the
 * application role (pos_app): not a superuser, not the owner of the tables.
 */
const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid');
if (process.env.NODE_ENV !== 'test' || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
  throw new Error('test:db solo corre con NODE_ENV=test contra una base local descartable');
}

const owner = ownerDb();
const TAG = `CI-26-${Date.now()}`;
let orgA: string;
let orgB: string;
let foreignProductId: string;
let saleAId: string;

before(async () => {
  orgA = (await owner.organization.findFirstOrThrow({ where: { name: 'Pos Demo Org' } })).id;
  orgB = (await owner.organization.findFirstOrThrow({ where: { name: 'Pos Isolation Org' } })).id;
  const foreign = await owner.product.create({
    data: { organizationId: orgB, name: `${TAG}-ajeno`, costPrice: 1, salePrice: 2 },
  });
  foreignProductId = foreign.id;
  // A sale of an OPEN shift: items of a closed one are rejected for another reason.
  const user = await owner.user.create({ data: { email: `${TAG.toLowerCase()}@pos.test`, name: TAG } });
  const store = await owner.store.create({ data: { organizationId: orgA, name: TAG, address: 'CI' } });
  const register = await owner.cashRegister.create({ data: { organizationId: orgA, storeId: store.id, name: TAG } });
  const shift = await owner.cashShift.create({
    data: { organizationId: orgA, cashRegisterId: register.id, openedById: user.id, base: 0 },
  });
  const seller = await owner.seller.create({ data: { organizationId: orgA, name: TAG } });
  const sale = await owner.sale.create({
    data: {
      organizationId: orgA, storeId: store.id, saleNumber: TAG, userId: user.id,
      sellerId: seller.id, shiftId: shift.id, subtotal: 0, total: 0,
    },
  });
  saleAId = sale.id;
});

after(async () => {
  await owner.saleItem.deleteMany({ where: { sale: { saleNumber: TAG } } });
  await owner.sale.deleteMany({ where: { saleNumber: TAG } });
  await owner.seller.deleteMany({ where: { name: TAG } });
  await owner.cashShift.deleteMany({ where: { cashRegister: { name: TAG } } });
  await owner.cashRegister.deleteMany({ where: { name: TAG } });
  await owner.store.deleteMany({ where: { name: TAG } });
  await owner.user.deleteMany({ where: { name: TAG } });
  await owner.category.deleteMany({ where: { name: { startsWith: TAG } } });
  await owner.product.deleteMany({ where: { name: { startsWith: TAG } } });
  await owner.$disconnect();
  await prisma.$disconnect();
});

const organizationsOf = (rows: { organizationId: string }[]) => [...new Set(rows.map((row) => row.organizationId))];

test('la prueba corre con un rol de aplicación sin privilegios de dueño', async () => {
  const [role] = await prisma.$queryRaw<{ super: boolean; bypass: boolean; owns: boolean }[]>`
    SELECT r.rolsuper AS super, r.rolbypassrls AS bypass,
           pg_has_role(current_user, c.relowner, 'MEMBER') AS owns
    FROM pg_roles r CROSS JOIN pg_class c
    WHERE r.rolname = current_user AND c.oid = 'public.sales'::regclass`;
  assert.deepEqual(role, { super: false, bypass: false, owns: false });
});

test('una consulta sin filtro de organización solo devuelve filas de la organización del actor', async () => {
  await runAsTenant(orgA, async () => {
    assert.deepEqual(organizationsOf(await prisma.product.findMany()), [orgA]);
    assert.deepEqual(organizationsOf(await prisma.sale.findMany()), [orgA]);
    assert.equal(await prisma.product.findUnique({ where: { id: foreignProductId } }), null);
    const raw = await prisma.$queryRaw<{ organizationId: string }[]>`
      SELECT DISTINCT organization_id AS "organizationId" FROM products`;
    assert.deepEqual(organizationsOf(raw), [orgA]);
  });
  await runAsTenant(orgB, async () => {
    assert.deepEqual(organizationsOf(await prisma.product.findMany()), [orgB]);
  });
});

test('dentro de una transacción interactiva también rige la organización del actor', async () => {
  await runAsTenant(orgA, async () => {
    const seen = await prisma.$transaction(async (tx) => organizationsOf(await tx.product.findMany()));
    assert.deepEqual(seen, [orgA]);
  });
});

test('sin organización en el contexto no se ve ninguna fila (falla cerrada)', async () => {
  assert.equal(await prisma.product.count(), 0);
  assert.equal(await prisma.$transaction((tx) => tx.sale.count()), 0);
});

test('peticiones simultáneas de dos organizaciones no se mezclan', async () => {
  const reads = Array.from({ length: 40 }, (_, index) => {
    const organizationId = index % 2 === 0 ? orgA : orgB;
    return runAsTenant(organizationId, async () =>
      assert.deepEqual(organizationsOf(await prisma.product.findMany()), [organizationId])
    );
  });
  await Promise.all(reads);
});

test('no se puede escribir una fila de otra organización', async () => {
  await runAsTenant(orgA, async () => {
    await assert.rejects(
      prisma.category.create({ data: { organizationId: orgB, name: `${TAG}-cruzada` } }),
      /row-level security/
    );
    const touched = await prisma.product.updateMany({ where: { id: foreignProductId }, data: { name: 'x' } });
    assert.equal(touched.count, 0);
  });
});

test('el acceso de sistema (auth y onboarding) ve todas las organizaciones', async () => {
  const seen = organizationsOf(await systemDb.product.findMany());
  assert.ok(seen.includes(orgA) && seen.includes(orgB));
});

test('un ítem de venta que apunta a un producto de otra organización falla en la BD', async () => {
  const data = { saleId: saleAId, productId: foreignProductId, quantity: 1, unitPrice: 2, subtotal: 2 };
  // Even the owner, which bypasses RLS, is stopped by the composite foreign key.
  await assert.rejects(owner.saleItem.create({ data }), /sale_items_org_product_fkey/);
  await runAsTenant(orgA, async () => {
    await assert.rejects(prisma.saleItem.create({ data }), /sale_items_org_product_fkey/);
  });
});
