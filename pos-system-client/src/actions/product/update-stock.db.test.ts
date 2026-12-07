import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { Actor } from '@/lib/auth/actor';
import { updateStockForActor } from './update-stock';
import { appDb, ownerDb } from '../../../test/db-clients';

/**
 * CC-POS-33: ajustes de stock relativos y con comprobación contra PostgreSQL
 * real (`pnpm test:db`). INCREMENT/DECREMENT son IN/OUT y SET es ADJUSTMENT;
 * todos dejan su movimiento y nunca dejan stock negativo.
 */
const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid');
if (process.env.NODE_ENV !== 'test' || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
  throw new Error('test:db solo corre con NODE_ENV=test contra una base local descartable');
}

const db = ownerDb();
// The code under test connects like the app does: application role + tenant (#26).
const app = appDb(() => actor.organizationId);
const TAG = `CI-66-UPD-${Date.now()}`;
let actor: Actor;
const productIds: string[] = [];

before(async () => {
  const org = await db.organization.findFirstOrThrow({ where: { name: 'Pos Demo Org', isDeleted: false } });
  const user = await db.user.findFirstOrThrow({ where: { email: 'propietario@pos.test', isDeleted: false } });
  actor = { userId: user.id, organizationId: org.id, role: 'OWNER', storeId: null };
});

after(async () => {
  await db.stockMovement.deleteMany({ where: { productId: { in: productIds } } });
  await db.product.deleteMany({ where: { id: { in: productIds } } });
  await app.$disconnect();
  await db.$disconnect();
});

const newProduct = async (stock: number) => {
  const product = await db.product.create({
    data: {
      organizationId: actor.organizationId,
      name: `${TAG}-${productIds.length}`,
      costPrice: 500,
      salePrice: 1000,
      currentStock: stock,
    },
  });
  productIds.push(product.id);
  return product.id;
};

const stockOf = async (productId: string) =>
  (await db.product.findUniqueOrThrow({ where: { id: productId } })).currentStock;

const movementsOf = (productId: string) =>
  db.stockMovement.findMany({ where: { productId }, orderBy: { createdAt: 'asc' } });

test('INCREMENT suma el stock y deja un movimiento IN con los valores anterior y nuevo', async () => {
  const productId = await newProduct(3);

  const result = await updateStockForActor(app, actor, productId, 2, 'INCREMENT');

  assert.equal(result.status, 200);
  assert.equal(await stockOf(productId), 5);
  const [movement] = await movementsOf(productId);
  assert.equal(movement.type, 'IN');
  assert.equal(movement.quantity, 2);
  assert.equal(movement.previousStock, 3);
  assert.equal(movement.newStock, 5);
});

test('DECREMENT resta el stock y deja un movimiento OUT con los valores anterior y nuevo', async () => {
  const productId = await newProduct(5);

  const result = await updateStockForActor(app, actor, productId, 2, 'DECREMENT');

  assert.equal(result.status, 200);
  assert.equal(await stockOf(productId), 3);
  const [movement] = await movementsOf(productId);
  assert.equal(movement.type, 'OUT');
  assert.equal(movement.quantity, 2);
  assert.equal(movement.previousStock, 5);
  assert.equal(movement.newStock, 3);
});

test('SET fija el stock como ADJUSTMENT, no como valor escrito a mano', async () => {
  const productId = await newProduct(4);

  const result = await updateStockForActor(app, actor, productId, 10, 'SET');

  assert.equal(result.status, 200);
  assert.equal(await stockOf(productId), 10);
  const [movement] = await movementsOf(productId);
  assert.equal(movement.type, 'ADJUSTMENT');
  assert.equal(movement.newStock, 10);
  assert.equal(movement.previousStock, 4);
});

test('DECREMENT mayor que el stock responde 400 y no cambia stock ni deja movimiento', async () => {
  const productId = await newProduct(2);

  const result = await updateStockForActor(app, actor, productId, 3, 'DECREMENT');

  assert.equal(result.status, 400);
  assert.match(result.message, /Stock insuficiente/);
  assert.equal(await stockOf(productId), 2);
  assert.equal((await movementsOf(productId)).length, 0);
});

test('N decrementos simultáneos sobre stock S < N dejan 0, S confirmados y el resto 400', async () => {
  const stock = 3;
  const attempts = 8;
  const productId = await newProduct(stock);

  const results = await Promise.all(
    Array.from({ length: attempts }, () => updateStockForActor(app, actor, productId, 1, 'DECREMENT'))
  );

  const confirmed = results.filter((result) => result.status === 200);
  const rejected = results.filter((result) => result.status === 400);
  assert.equal(confirmed.length, stock);
  assert.equal(rejected.length, attempts - stock);
  assert.equal(await stockOf(productId), 0);

  const movements = await movementsOf(productId);
  assert.equal(movements.length, stock);
  const sorted = [...movements].sort((a, b) => a.newStock - b.newStock);
  assert.deepEqual(sorted.map((m) => [m.previousStock, m.newStock]), [[1, 0], [2, 1], [3, 2]]);
});

test('SET 0 deja el stock en 0 con un ADJUSTMENT (regresión de #66, cierra #51)', async () => {
  const productId = await newProduct(3);

  const result = await updateStockForActor(app, actor, productId, 0, 'SET');

  assert.equal(result.status, 200, result.message);
  assert.equal(await stockOf(productId), 0);
  const [movement] = await movementsOf(productId);
  assert.deepEqual(
    [movement.type, movement.quantity, movement.previousStock, movement.newStock],
    ['ADJUSTMENT', 0, 3, 0]
  );
});

test('INCREMENT o DECREMENT con 0 siguen rechazados y no dejan movimiento', async () => {
  const productId = await newProduct(2);

  for (const type of ['INCREMENT', 'DECREMENT'] as const) {
    const result = await updateStockForActor(app, actor, productId, 0, type);
    assert.equal(result.status, 400, type);
    assert.match(result.message, /mayor a 0/);
  }

  assert.equal(await stockOf(productId), 2);
  assert.equal((await movementsOf(productId)).length, 0);
});
