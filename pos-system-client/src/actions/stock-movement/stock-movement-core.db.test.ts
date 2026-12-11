import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { RuleError } from '@pos/core/errors';
import { recordStockEntries, recordStockMovements } from '@pos/core/stock-movements';
import { createStockMovementInputSchema } from './stock-movement.schemas';
import { appDb, ownerDb } from '../../../test/db-clients';

/**
 * CC-POS-09: movimientos de stock del núcleo, como los llama la web, contra
 * PostgreSQL real (`pnpm test:db`). Crea sus productos en la organización
 * demo y los borra al final. La API los prueba por HTTP en
 * `pos-system-server/src/stock/stock-movements.db.test.ts`.
 */
const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid');
if (process.env.NODE_ENV !== 'test' || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
  throw new Error('test:db solo corre con NODE_ENV=test contra una base local descartable');
}

const db = ownerDb();
// The code under test connects like the app does: application role + tenant (#26).
const app = appDb(() => organizationId);
const TAG = `CI-17-SM-${Date.now()}`;
let organizationId: string;
let userId: string;
const productIds: string[] = [];

before(async () => {
  organizationId = (await db.organization.findFirstOrThrow({ where: { name: 'Pos Demo Org', isDeleted: false } })).id;
  userId = (await db.user.findFirstOrThrow({ where: { email: 'propietario@pos.test', isDeleted: false } })).id;
});

after(async () => {
  await db.auditLog.deleteMany({ where: { targetId: { in: productIds } } });
  await db.stockMovement.deleteMany({ where: { productId: { in: productIds } } });
  await db.product.deleteMany({ where: { id: { in: productIds } } });
  await app.$disconnect();
  await db.$disconnect();
});

const newProduct = async (stock: number) => {
  const product = await db.product.create({
    data: { organizationId, name: `${TAG}-${productIds.length}`, costPrice: 500, salePrice: 1000, currentStock: stock },
  });
  productIds.push(product.id);
  return product.id;
};

const owner = () => ({ organizationId, userId, role: 'OWNER' as const, storeId: null });

const move = (productId: string, type: 'IN' | 'OUT' | 'ADJUSTMENT', quantity: number) =>
  app.$transaction(async (tx) => {
    const [movement] = await recordStockMovements(tx, owner(), { type, items: [{ productId, quantity }], reason: TAG });
    return movement;
  });

/** What the recepción of a compra writes: Entradas in its own transaction. */
const receive = (productId: string, quantity: number) =>
  app.$transaction((tx) =>
    recordStockEntries(tx, { organizationId, userId }, [
      { productId, quantity, storeId: null, reason: TAG, reference: null },
    ])
  );

test('entradas simultáneas (recepción de compras) suman todas sin pisarse', async () => {
  const productId = await newProduct(1);

  await Promise.all(Array.from({ length: 5 }, () => receive(productId, 2)));

  assert.equal((await db.product.findUniqueOrThrow({ where: { id: productId } })).currentStock, 11);
  const movements = await db.stockMovement.findMany({ where: { productId }, orderBy: { newStock: 'asc' } });
  assert.deepEqual(movements.map((m) => [m.previousStock, m.newStock]), [[1, 3], [3, 5], [5, 7], [7, 9], [9, 11]]);
});

test('una salida mayor que el stock se rechaza sin tocar el producto ni dejar movimiento', async () => {
  const productId = await newProduct(2);

  await assert.rejects(move(productId, 'OUT', 3), (error) =>
    error instanceof RuleError && /Disponible: 2, Requerido: 3/.test(error.message)
  );

  assert.equal((await db.product.findUniqueOrThrow({ where: { id: productId } })).currentStock, 2);
  assert.equal(await db.stockMovement.count({ where: { productId } }), 0);
});

test('N salidas simultáneas sobre stock S < N dejan 0: S confirmadas y el resto rechazadas', async () => {
  const stock = 3;
  const attempts = 8;
  const productId = await newProduct(stock);

  const results = await Promise.allSettled(Array.from({ length: attempts }, () => move(productId, 'OUT', 1)));

  assert.equal(results.filter((r) => r.status === 'fulfilled').length, stock);
  for (const r of results) if (r.status === 'rejected') assert.ok(r.reason instanceof RuleError, String(r.reason));
  assert.equal((await db.product.findUniqueOrThrow({ where: { id: productId } })).currentStock, 0);
  const movements = await db.stockMovement.findMany({ where: { productId }, orderBy: { newStock: 'asc' } });
  assert.deepEqual(movements.map((m) => [m.previousStock, m.newStock]), [[1, 0], [2, 1], [3, 2]]);
});

test('un ajuste a 0 deja el stock en 0 y registra previousStock/newStock (#51)', async () => {
  const productId = await newProduct(4);

  const movement = await move(productId, 'ADJUSTMENT', 0);

  assert.equal((await db.product.findUniqueOrThrow({ where: { id: productId } })).currentStock, 0);
  assert.deepEqual(
    [movement?.type, movement?.quantity, movement?.previousStock, movement?.newStock],
    ['ADJUSTMENT', 0, 4, 0]
  );
});

test('entrada y salida con cantidad 0 siguen rechazadas (#51)', async () => {
  const productId = await newProduct(2);

  for (const type of ['IN', 'OUT'] as const) {
    await assert.rejects(move(productId, type, 0), (error) =>
      error instanceof RuleError && /mayor a 0/.test(error.message)
    );
  }

  assert.equal((await db.product.findUniqueOrThrow({ where: { id: productId } })).currentStock, 2);
  assert.equal(await db.stockMovement.count({ where: { productId } }), 0);
});

test('el esquema admite cantidad 0 solo en ADJUSTMENT (#51)', () => {
  const base = { productId: randomUUID(), reason: null, reference: null, storeId: null };

  assert.equal(createStockMovementInputSchema.safeParse({ ...base, type: 'ADJUSTMENT', quantity: 0 }).success, true);
  for (const type of ['IN', 'OUT'] as const) {
    assert.equal(createStockMovementInputSchema.safeParse({ ...base, type, quantity: 0 }).success, false, type);
  }
  assert.equal(createStockMovementInputSchema.safeParse({ ...base, type: 'ADJUSTMENT', quantity: -1 }).success, false);
});
