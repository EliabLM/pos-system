import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { findSaleRecord, findSales, listSales } from '@pos/core/sale-queries';
import type { Actor } from '@/lib/auth/actor';
import {
  closeShiftForActor,
  countShiftCloseForActor,
  openShiftForActor,
} from '../shift/shift-transaction';
import { createSaleForActor } from './sale-transaction';
import { saleInclude } from './sale.include';
import { appDb, ownerDb } from '../../../test/db-clients';

/**
 * #366: «Vencida» is one calculation of the core. For the same data, the web's
 * table (`findSales`) and the list of the API and the app (`listSales`) answer
 * the same sales, in each organization (`pnpm test:db`).
 */
const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid');
if (process.env.NODE_ENV !== 'test' || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
  throw new Error('test:db solo corre con NODE_ENV=test contra una base local descartable');
}

const db = ownerDb();
const TAG = `CI-366-${Date.now()}`;

type SaleName = 'overdue' | 'oldOverdue' | 'current' | 'settled' | 'paid';

interface Business {
  owner: Actor;
  app: ReturnType<typeof appDb>;
  sales: Record<SaleName, string>;
  shiftId: string;
}

const organizationIds: string[] = [];
const userIds: string[] = [];
let alpha: Business;
let beta: Business;

/** An organization with one sale of each kind, sold by its owner. */
const createBusiness = async (key: string): Promise<Business> => {
  const organization = await db.organization.create({
    data: { name: `${TAG}-${key}`, email: `${TAG}-${key}@pos.test` },
  });
  const organizationId = organization.id;
  organizationIds.push(organizationId);
  const app = appDb(() => organizationId);
  const storeId = (
    await db.store.create({
      data: { organizationId, name: `${TAG}-${key}`, address: 'Calle 366', saleNumberPrefix: 'V' },
    })
  ).id;
  const cashRegisterId = (await db.cashRegister.create({ data: { organizationId, storeId, name: 'Caja' } })).id;
  const cashId = (await db.paymentMethod.create({ data: { organizationId, name: 'Efectivo', type: 'CASH' } })).id;
  const productId = (
    await db.product.create({
      data: { organizationId, name: 'Arroz', costPrice: 500, salePrice: 1_000, currentStock: 100 },
    })
  ).id;
  const sellerId = (await db.seller.create({ data: { organizationId, name: 'Vendedora' } })).id;
  const user = await db.user.create({
    data: { email: `${TAG.toLowerCase()}-${key}@test.co`, name: key, emailVerified: true },
  });
  userIds.push(user.id);
  const owner: Actor = { userId: user.id, organizationId, role: 'OWNER', storeId: null };
  const shift = await openShiftForActor(app, owner, { cashRegisterId, base: 0 });
  assert.equal(shift.status, 201, shift.message);

  /** Sells 5.000; with a due date it is a venta a crédito. */
  const sell = async (dueDate: string | null, paid: number) => {
    const result = await createSaleForActor(app, owner, {
      saleData: {
        storeId,
        sellerId,
        status: dueDate ? 'PENDING' : 'PAID',
        ...(dueDate ? { dueDate: new Date(`${dueDate}T12:00:00-05:00`) } : {}),
      },
      saleItems: [{ productId, quantity: 5, unitPrice: 1_000 }],
      salePayments: paid ? [{ paymentMethodId: cashId, amount: paid }] : [],
    });
    assert.equal(result.status, 201, result.message);
    return result.data!.id;
  };

  const sales = {
    overdue: await sell('2026-01-15', 1_000),
    oldOverdue: await sell('2026-01-15', 0),
    current: await sell('2999-01-15', 0),
    settled: await sell('2026-01-15', 5_000),
    paid: await sell(null, 5_000),
  };
  // The status the web wrote before «vencida» was computed.
  await db.sale.update({ where: { id: sales.oldOverdue }, data: { status: 'OVERDUE' } });
  return { owner, app, sales, shiftId: shift.data!.id };
};

before(async () => {
  alpha = await createBusiness('alfa');
  beta = await createBusiness('beta');
});

after(async () => {
  const where = { organizationId: { in: organizationIds } };
  await db.salePayment.deleteMany({ where: { sale: where } });
  await db.saleItem.deleteMany({ where: { sale: where } });
  await db.sale.deleteMany({ where });
  await db.stockMovement.deleteMany({ where });
  await db.cashShift.deleteMany({ where });
  await db.cashRegister.deleteMany({ where });
  await db.paymentMethod.deleteMany({ where });
  await db.product.deleteMany({ where });
  await db.seller.deleteMany({ where });
  await db.user.deleteMany({ where: { id: { in: userIds } } });
  await db.store.deleteMany({ where });
  await db.organization.deleteMany({ where: { id: { in: organizationIds } } });
  await alpha?.app.$disconnect();
  await beta?.app.$disconnect();
  await db.$disconnect();
});

const webIds = async ({ app, owner }: Business, status: 'OVERDUE' | 'PENDING' | 'PAID') => {
  const { total, sales } = await findSales(app, owner, { status }, { include: saleInclude, skip: 0, take: 50 });
  assert.equal(total, sales.length);
  return sales.map((sale) => sale.id).sort();
};

const apiIds = async ({ app, owner }: Business, status: 'OVERDUE' | 'CREDIT' | 'PAID') =>
  (await listSales(app, owner, { status }, { limit: 50 })).data.map((sale) => sale.id).sort();

const idsOf = ({ sales }: Business, ...names: SaleName[]) => names.map((name) => sales[name]).sort();

test('el filtro Vencida da la misma lista en la web y en la API, en cada organización', async () => {
  for (const business of [alpha, beta]) {
    const expected = idsOf(business, 'overdue', 'oldOverdue');
    assert.deepEqual(await apiIds(business, 'OVERDUE'), expected);
    assert.deepEqual(await webIds(business, 'OVERDUE'), expected);
  }
});

test('el filtro Pendiente de la web es el A crédito de la API: incluye las vencidas', async () => {
  const expected = idsOf(alpha, 'overdue', 'oldOverdue', 'current');
  assert.deepEqual(await apiIds(alpha, 'CREDIT'), expected);
  assert.deepEqual(await webIds(alpha, 'PENDING'), expected);
});

test('una venta a crédito cobrada completa al crearla queda pagada', async () => {
  const expected = idsOf(alpha, 'settled', 'paid');
  assert.deepEqual(await webIds(alpha, 'PAID'), expected);
  assert.deepEqual(await apiIds(alpha, 'PAID'), expected);
  const settled = await db.sale.findUniqueOrThrow({ where: { id: alpha.sales.settled } });
  assert.equal(settled.status, 'PAID');
  assert.ok(settled.paidDate);
});

test('la web recibe la misma marca de vencida que la API, en la tabla y en el detalle', async () => {
  const { app, owner, sales } = alpha;
  const table = await findSales(app, owner, {}, { include: saleInclude, skip: 0, take: 50 });
  const api = await listSales(app, owner, {}, { limit: 50 });
  assert.deepEqual(
    Object.fromEntries(table.sales.map((sale) => [sale.id, sale.overdue])),
    Object.fromEntries(api.data.map((sale) => [sale.id, sale.overdue]))
  );
  assert.equal((await findSaleRecord(app, owner, { id: sales.overdue }, saleInclude))?.overdue, true);
  assert.equal((await findSaleRecord(app, owner, { id: sales.current }, saleInclude))?.overdue, false);
});

// What was stored before #366: a crédito collected in full stayed PENDING.
const MIGRATION = new URL(
  '../../../../pos-system-server/prisma/migrations/20261210000000_credit_collected_is_paid/migration.sql',
  import.meta.url
);

test('la migración deja pagadas las ventas a crédito ya cobradas, también las de un turno cerrado', async () => {
  const { app, owner, sales, shiftId } = beta;
  await db.sale.update({ where: { id: sales.settled }, data: { status: 'PENDING', paidDate: null } });
  // A payment with the old «Crédito» method is not money collected.
  const creditMethod = await db.paymentMethod.create({
    data: { organizationId: owner.organizationId, name: 'Crédito', type: 'CREDIT' },
  });
  await db.salePayment.create({
    data: { saleId: sales.current, shiftId, paymentMethodId: creditMethod.id, amount: 5_000 },
  });
  const counted = await countShiftCloseForActor(app, owner, shiftId, { countedCash: 11_000 });
  assert.equal(counted.status, 200, counted.message);
  const closed = await closeShiftForActor(app, owner, shiftId, { note: 'prueba' });
  assert.equal(closed.status, 200, closed.message);

  await db.$executeRawUnsafe(readFileSync(MIGRATION, 'utf8'));

  const stored = await db.sale.findMany({ where: { organizationId: owner.organizationId } });
  const statusOf = (id: string) => stored.find((sale) => sale.id === id)?.status;
  assert.equal(statusOf(sales.settled), 'PAID');
  assert.ok(stored.find((sale) => sale.id === sales.settled)?.paidDate);
  assert.equal(statusOf(sales.overdue), 'PENDING', 'con saldo sigue a crédito');
  assert.equal(statusOf(sales.oldOverdue), 'OVERDUE');
  assert.equal(statusOf(sales.current), 'PENDING', 'el medio Crédito no cuenta como cobrado');
  assert.deepEqual(await webIds(beta, 'OVERDUE'), idsOf(beta, 'overdue', 'oldOverdue'));
});
