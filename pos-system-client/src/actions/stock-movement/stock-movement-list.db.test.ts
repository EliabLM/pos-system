import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { listStockMovementsByDateRange } from './stock-movement-list';
import { appDb, ownerDb } from '../../../test/db-clients';

/**
 * #28: pages of stock movements against real PostgreSQL. Movements written in
 * the same insert share `created_at`; with `id` as tie-breaker the pages
 * neither repeat nor skip any of them.
 */
const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid');
if (process.env.NODE_ENV !== 'test' || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
  throw new Error('test:db solo corre con NODE_ENV=test contra una base local descartable');
}

const db = ownerDb();
// The code under test connects like the app does: application role + tenant (#26).
const app = appDb(() => organizationId);
const TAG = `CI-28-pag-${Date.now()}`;
const AT = new Date('2026-11-20T15:00:00.000Z');
let organizationId: string;
let productId: string;

before(async () => {
  organizationId = (await db.organization.findFirstOrThrow({ where: { name: 'Pos Demo Org', isDeleted: false } })).id;
  productId = (await db.product.create({
    data: { organizationId, name: TAG, costPrice: 1, salePrice: 2, currentStock: 0 },
  })).id;
  // Five movements with the same instant, as one sale's lines are written
  await db.stockMovement.createMany({
    data: Array.from({ length: 5 }, (_, i) => ({
      organizationId, productId, type: 'IN' as const, quantity: i + 1,
      previousStock: 0, newStock: i + 1, reason: TAG, createdAt: AT,
    })),
  });
});

after(async () => {
  await db.stockMovement.deleteMany({ where: { productId } });
  await db.product.deleteMany({ where: { id: productId } });
  await app.$disconnect();
  await db.$disconnect();
});

test('movimientos con el mismo created_at repartidos en páginas: ninguno se repite ni se pierde', async () => {
  const filters = { from: new Date(AT.getTime() - 1000), to: new Date(AT.getTime() + 1000), productId };
  const pages = [];
  for (let skip = 0; skip < 6; skip += 2) {
    pages.push(await listStockMovementsByDateRange(app, organizationId, filters, { skip, take: 2 }));
  }
  assert.deepEqual(pages.map((page) => page.length), [2, 2, 1]);
  const ids = pages.flat().map((movement) => movement.id);
  const all = await db.stockMovement.findMany({ where: { productId }, select: { id: true } });
  assert.equal(new Set(ids).size, 5, 'sin repetidos entre páginas');
  assert.deepEqual([...ids].sort(), all.map((m) => m.id).sort(), 'todas las filas aparecen');
  assert.deepEqual(ids, [...ids].sort().reverse(), 'el empate se resuelve por id descendente');
});

test('otra organización no ve los movimientos', async () => {
  const foreignId = (await db.organization.findFirstOrThrow({ where: { name: 'Pos Isolation Org', isDeleted: false } })).id;
  const page = await listStockMovementsByDateRange(
    app,
    foreignId,
    { from: new Date(AT.getTime() - 1000), to: new Date(AT.getTime() + 1000), productId },
    { skip: 0, take: 50 }
  );
  assert.deepEqual(page, []);
});
