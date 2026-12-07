import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { Actor } from '@/lib/auth/actor';
import { recordStockMovement } from './record-stock-movement';
import { deleteStockMovementForActor } from './stock-movement-transaction';
import { appDb, ownerDb } from '../../../test/db-clients';

/**
 * CC-POS-33: borrar el último movimiento revierte el stock en la misma
 * transacción y con la fila del producto bloqueada. Contra PostgreSQL real
 * (`pnpm test:db`): dos operaciones simultáneas no dejan stock negativo ni
 * movimientos descuadrados.
 */
const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid');
if (process.env.NODE_ENV !== 'test' || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
  throw new Error('test:db solo corre con NODE_ENV=test contra una base local descartable');
}

const db = ownerDb();
// The code under test connects like the app does: application role + tenant (#26).
const app = appDb(() => actor.organizationId);
const TAG = `CI-66-DEL-${Date.now()}`;
let actor: Actor;
let foreignOrgId: string;
const productIds: string[] = [];

before(async () => {
  const org = await db.organization.findFirstOrThrow({ where: { name: 'Pos Demo Org', isDeleted: false } });
  const user = await db.user.findFirstOrThrow({ where: { email: 'propietario@pos.test', isDeleted: false } });
  const foreign = await db.organization.findFirstOrThrow({ where: { name: 'Pos Isolation Org', isDeleted: false } });
  actor = { userId: user.id, organizationId: org.id, role: 'OWNER', storeId: null };
  foreignOrgId = foreign.id;
});

after(async () => {
  await db.stockMovement.deleteMany({ where: { productId: { in: productIds } } });
  await db.product.deleteMany({ where: { id: { in: productIds } } });
  await app.$disconnect();
  await db.$disconnect();
});

const newProduct = async (stock: number, organizationId = actor.organizationId) => {
  const product = await db.product.create({
    data: {
      organizationId,
      name: `${TAG}-${productIds.length}`,
      costPrice: 500,
      salePrice: 1000,
      currentStock: stock,
    },
  });
  productIds.push(product.id);
  return product.id;
};

const move = (productId: string, type: 'IN' | 'OUT', quantity: number, organizationId = actor.organizationId) =>
  // Another organization's movement is a fixture: the app role cannot write it.
  (organizationId === actor.organizationId ? app : db).$transaction((tx) =>
    recordStockMovement(tx, organizationId, actor.userId, {
      productId,
      storeId: null,
      type,
      quantity,
      reason: TAG,
      reference: null,
    })
  );

const stockOf = async (productId: string) =>
  (await db.product.findUniqueOrThrow({ where: { id: productId } })).currentStock;

const movementsOf = (productId: string) =>
  db.stockMovement.findMany({
    where: { productId },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });

/** El stock es el último `newStock` del libro y cada movimiento encadena con el anterior. */
const assertStockMatchesMovements = async (productId: string, initialStock: number) => {
  const movements = await movementsOf(productId);
  let expected = initialStock;
  for (const movement of movements) {
    assert.equal(movement.previousStock, expected, `previousStock de ${movement.id}`);
    expected = movement.newStock;
  }
  assert.equal(await stockOf(productId), expected, 'el stock coincide con los movimientos');
  return movements;
};

test('borrar el último movimiento revierte su efecto y lo elimina', async () => {
  const productId = await newProduct(5);
  const movement = await move(productId, 'IN', 2);
  assert.equal(await stockOf(productId), 7);

  const result = await deleteStockMovementForActor(app, actor, movement.id);

  assert.equal(result.status, 200);
  assert.equal(await stockOf(productId), 5);
  assert.equal((await movementsOf(productId)).length, 0);
});

test('no se puede borrar un movimiento que no es el último: 409 sin cambios', async () => {
  const productId = await newProduct(5);
  const first = await move(productId, 'IN', 2);
  await move(productId, 'IN', 1);

  const result = await deleteStockMovementForActor(app, actor, first.id);

  assert.equal(result.status, 409);
  assert.match(result.message, /último movimiento/);
  assert.equal(await stockOf(productId), 8);
  assert.equal((await movementsOf(productId)).length, 2);
});

test('un movimiento de otra organización responde 404 sin tocarlo', async () => {
  const foreignProductId = await newProduct(3, foreignOrgId);
  const foreignMovement = await move(foreignProductId, 'IN', 1, foreignOrgId);

  const result = await deleteStockMovementForActor(app, actor, foreignMovement.id);

  assert.equal(result.status, 404);
  assert.equal(await db.stockMovement.count({ where: { id: foreignMovement.id } }), 1);
  assert.equal(await stockOf(foreignProductId), 4);
});

test('borrar el último movimiento mientras se registra otro deja el stock cuadrado con los movimientos', async () => {
  const initialStock = 5;
  const productId = await newProduct(initialStock);
  const only = await move(productId, 'IN', 1);

  const [deleted, added] = await Promise.all([
    deleteStockMovementForActor(app, actor, only.id),
    move(productId, 'IN', 3),
  ]);

  assert.ok([200, 409].includes(deleted.status), `borrado: ${deleted.status} ${deleted.message}`);
  assert.equal(added.type, 'IN');
  await assertStockMatchesMovements(productId, initialStock);
});
