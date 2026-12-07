import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { Actor } from '@/lib/auth/actor';
import { createSaleForActor } from '../sale/sale-transaction';
import { addSaleItemForActor, deleteSaleItemForActor, updateSaleItemForActor } from './sale-item-transaction';
import { appDb, ownerDb } from '../../../test/db-clients';

/**
 * CC-POS-33: los ítems de venta descuentan y devuelven stock con el helper
 * (`recordStockMovement`) dentro de su transacción. Contra PostgreSQL real
 * (`pnpm test:db`): agregar dos ítems a la vez sobre la última unidad confirma
 * uno solo y el otro recibe 400, nunca un 500.
 */
const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid');
if (process.env.NODE_ENV !== 'test' || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
  throw new Error('test:db solo corre con NODE_ENV=test contra una base local descartable');
}

const db = ownerDb();
// The code under test connects like the app does: application role + tenant (#26).
const app = appDb(() => actor.organizationId);
const TAG = `CI-66-ITEM-${Date.now()}`;
let actor: Actor;
let storeId: string;
let sellerId: string;
let cashRegisterId: string;
let shiftId: string;
let userId: string;
const productIds: string[] = [];

before(async () => {
  const org = await db.organization.findFirstOrThrow({ where: { name: 'Pos Demo Org', isDeleted: false } });
  // The seeded owner already has an OPEN shift (one per person), so the test
  // creates its own account and opens a shift with it.
  const user = await db.user.create({
    data: { email: `${TAG.toLowerCase()}-owner@test.co`, name: `${TAG} Owner`, emailVerified: true },
  });
  userId = user.id;
  actor = { userId: user.id, organizationId: org.id, role: 'OWNER', storeId: null };

  const store = await db.store.create({
    data: { organizationId: org.id, name: TAG, address: 'Prueba CI', saleNumberPrefix: 'T66' },
  });
  storeId = store.id;
  const register = await db.cashRegister.create({
    data: { organizationId: org.id, storeId, name: `${TAG}-caja` },
  });
  cashRegisterId = register.id;
  const shift = await db.cashShift.create({
    data: { organizationId: org.id, cashRegisterId, openedById: user.id, base: 0 },
  });
  shiftId = shift.id;
  const seller = await db.seller.create({ data: { organizationId: org.id, name: `${TAG}-vendedor` } });
  sellerId = seller.id;
});

after(async () => {
  const sales = await db.sale.findMany({ where: { storeId }, select: { id: true } });
  const saleIds = sales.map((sale) => sale.id);
  await db.salePayment.deleteMany({ where: { saleId: { in: saleIds } } });
  await db.saleItem.deleteMany({ where: { saleId: { in: saleIds } } });
  await db.stockMovement.deleteMany({ where: { productId: { in: productIds } } });
  await db.sale.deleteMany({ where: { id: { in: saleIds } } });
  await db.product.deleteMany({ where: { id: { in: productIds } } });
  await db.cashShift.delete({ where: { id: shiftId } });
  await db.cashRegister.delete({ where: { id: cashRegisterId } });
  await db.store.delete({ where: { id: storeId } });
  await db.seller.delete({ where: { id: sellerId } });
  await db.user.delete({ where: { id: userId } });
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

const newSale = async (items: { productId: string; quantity: number }[]) => {
  const result = await createSaleForActor(app, actor, {
    saleData: { storeId, sellerId },
    saleItems: items.map((item) => ({ ...item, unitPrice: 1000 })),
  });
  assert.equal(result.status, 201, result.message);
  assert.ok(result.data);
  return result.data;
};

const stockOf = async (productId: string) =>
  (await db.product.findUniqueOrThrow({ where: { id: productId } })).currentStock;

test('agregar la última unidad desde dos ítems de venta a la vez: uno confirma y el otro da 400, nunca 500', async () => {
  const productId = await newProduct(2);
  const sale = await newSale([{ productId, quantity: 1 }]);
  assert.equal(await stockOf(productId), 1);

  const results = await Promise.all([
    addSaleItemForActor(app, actor, sale.id, { productId, quantity: 1 }),
    addSaleItemForActor(app, actor, sale.id, { productId, quantity: 1 }),
  ]);

  const statuses = results.map((result) => result.status).sort();
  assert.deepEqual(statuses, [201, 400]);
  assert.equal(await stockOf(productId), 0);
  assert.equal(await db.saleItem.count({ where: { saleId: sale.id, isDeleted: false } }), 2);

  const movements = await db.stockMovement.findMany({ where: { productId }, orderBy: { createdAt: 'asc' } });
  assert.equal(movements.length, 2, 'la venta inicial y el ítem agregado, sin movimientos del rechazado');
  assert.ok(movements.every((movement) => movement.type === 'OUT'));
});

test('aumentar la cantidad de un ítem más allá del stock da 400 y no deja cambios', async () => {
  const productId = await newProduct(5);
  const sale = await newSale([{ productId, quantity: 1 }]);
  const [item] = await db.saleItem.findMany({ where: { saleId: sale.id } });

  const result = await updateSaleItemForActor(app, actor, item.id, { quantity: 6 });

  assert.equal(result.status, 400);
  assert.match(result.message, /Stock insuficiente/);
  assert.equal(await stockOf(productId), 4);
  assert.equal((await db.saleItem.findUniqueOrThrow({ where: { id: item.id } })).quantity, 1);
});

test('subir y bajar la cantidad de un ítem mueve el stock con su movimiento', async () => {
  const productId = await newProduct(5);
  const sale = await newSale([{ productId, quantity: 1 }]);
  const [item] = await db.saleItem.findMany({ where: { saleId: sale.id } });

  const up = await updateSaleItemForActor(app, actor, item.id, { quantity: 4 });
  assert.equal(up.status, 200, up.message);
  assert.equal(await stockOf(productId), 1);

  const down = await updateSaleItemForActor(app, actor, item.id, { quantity: 2 });
  assert.equal(down.status, 200, down.message);
  assert.equal(await stockOf(productId), 3);

  const movements = await db.stockMovement.findMany({
    where: { productId, reference: sale.id },
    orderBy: { createdAt: 'asc' },
  });
  assert.deepEqual(
    movements.map((movement) => [movement.type, movement.quantity, movement.previousStock, movement.newStock]),
    [
      ['OUT', 1, 5, 4],
      ['OUT', 3, 4, 1],
      ['IN', 2, 1, 3],
    ]
  );
});

test('borrar un ítem devuelve su cantidad al stock; el último ítem no se puede borrar', async () => {
  const productA = await newProduct(5);
  const productB = await newProduct(5);
  const sale = await newSale([
    { productId: productA, quantity: 2 },
    { productId: productB, quantity: 1 },
  ]);
  assert.equal(await stockOf(productA), 3);
  const itemA = await db.saleItem.findFirstOrThrow({ where: { saleId: sale.id, productId: productA } });

  const deleted = await deleteSaleItemForActor(app, actor, itemA.id);

  assert.equal(deleted.status, 200, deleted.message);
  assert.equal(await stockOf(productA), 5);
  const restore = await db.stockMovement.findFirstOrThrow({
    where: { productId: productA, reference: sale.id },
    orderBy: { createdAt: 'desc' },
  });
  assert.deepEqual([restore.type, restore.quantity, restore.previousStock, restore.newStock], ['IN', 2, 3, 5]);

  const lastItem = await db.saleItem.findFirstOrThrow({ where: { saleId: sale.id, isDeleted: false } });
  const rejected = await deleteSaleItemForActor(app, actor, lastItem.id);
  assert.equal(rejected.status, 400);
  assert.match(rejected.message, /último artículo/);
});
