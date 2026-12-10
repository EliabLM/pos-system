import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { InvalidCursorError } from '@pos/core/pagination';
import { findSales, type SaleSearchFilters } from '@pos/core/sale-queries';
import type { Actor } from '@/lib/auth/actor';
import { openShiftForActor } from '../shift/shift-transaction';
import { saleInclude } from './sale.include';
import { appDb, ownerDb } from '../../../test/db-clients';

/**
 * #370: the web's table reads the sales by cursor, so it reaches all of them
 * and not only the 50 newest (`pnpm test:db`).
 */
const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid');
if (process.env.NODE_ENV !== 'test' || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
  throw new Error('test:db solo corre con NODE_ENV=test contra una base local descartable');
}

const db = ownerDb();
const TAG = `CI-370-${Date.now()}`;
const SALES = 120;

interface Business {
  owner: Actor;
  app: ReturnType<typeof appDb>;
  /** Newest first. */
  saleIds: string[];
}

const organizationIds: string[] = [];
const userIds: string[] = [];
let alpha: Business;
let beta: Business;

/** An organization with `count` sales; every three of them share their date. */
const createBusiness = async (key: string, count: number): Promise<Business> => {
  const organizationId = (
    await db.organization.create({ data: { name: `${TAG}-${key}`, email: `${TAG}-${key}@pos.test` } })
  ).id;
  organizationIds.push(organizationId);
  const app = appDb(() => organizationId);
  const storeId = (
    await db.store.create({
      data: { organizationId, name: `${TAG}-${key}`, address: 'Calle 370', saleNumberPrefix: 'V' },
    })
  ).id;
  const cashRegisterId = (await db.cashRegister.create({ data: { organizationId, storeId, name: 'Caja' } })).id;
  const sellerId = (await db.seller.create({ data: { organizationId, name: 'Vendedora' } })).id;
  const user = await db.user.create({
    data: { email: `${TAG.toLowerCase()}-${key}@test.co`, name: key, emailVerified: true },
  });
  userIds.push(user.id);
  const owner: Actor = { userId: user.id, organizationId, role: 'OWNER', storeId: null };
  const shift = await openShiftForActor(app, owner, { cashRegisterId, base: 0 });
  assert.equal(shift.status, 201, shift.message);

  const start = Date.parse('2026-03-01T12:00:00-05:00');
  await db.sale.createMany({
    data: Array.from({ length: count }, (_, index) => ({
      organizationId,
      storeId,
      sellerId,
      userId: user.id,
      shiftId: shift.data!.id,
      saleNumber: `V-${index + 1}`,
      subtotal: 1_000,
      total: 1_000,
      saleDate: new Date(start + Math.floor(index / 3) * 60_000),
    })),
  });
  const stored = await db.sale.findMany({
    where: { organizationId },
    select: { id: true },
    orderBy: [{ saleDate: 'desc' }, { id: 'desc' }],
  });
  return { owner, app, saleIds: stored.map((sale) => sale.id) };
};

before(async () => {
  alpha = await createBusiness('alfa', SALES);
  beta = await createBusiness('beta', 3);
});

after(async () => {
  const where = { organizationId: { in: organizationIds } };
  await db.sale.deleteMany({ where });
  await db.cashShift.deleteMany({ where });
  await db.cashRegister.deleteMany({ where });
  await db.seller.deleteMany({ where });
  await db.user.deleteMany({ where: { id: { in: userIds } } });
  await db.store.deleteMany({ where });
  await db.organization.deleteMany({ where: { id: { in: organizationIds } } });
  await alpha?.app.$disconnect();
  await beta?.app.$disconnect();
  await db.$disconnect();
});

/** Every page of the web's table, following the cursor to the end. */
const readAll = async ({ app, owner }: Business, filters: SaleSearchFilters = {}) => {
  const pages: string[][] = [];
  let cursor: string | undefined;
  do {
    const page = await findSales(app, owner, filters, { include: saleInclude, cursor, limit: 50 });
    pages.push(page.data.map((sale) => sale.id));
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return pages;
};

test('con más de 50 ventas la tabla de la web llega a todas, de la más reciente a la más vieja', async () => {
  const pages = await readAll(alpha);
  assert.deepEqual(
    pages.map((page) => page.length),
    [50, 50, 20]
  );
  assert.deepEqual(pages.flat(), alpha.saleIds);
});

test('el cursor respeta los filtros de la tabla', async () => {
  // `V-1` is also inside `V-10`…`V-19` and `V-100`…`V-120`: 32 sales.
  const pages = await readAll(alpha, { search: 'V-1' });
  assert.equal(pages.flat().length, 32);
});

test('el cursor de otra organización no sirve', async () => {
  const first = await findSales(beta.app, beta.owner, {}, { include: saleInclude, limit: 1 });
  assert.ok(first.nextCursor);
  await assert.rejects(
    findSales(alpha.app, alpha.owner, {}, { include: saleInclude, cursor: first.nextCursor, limit: 50 }),
    InvalidCursorError
  );
});
