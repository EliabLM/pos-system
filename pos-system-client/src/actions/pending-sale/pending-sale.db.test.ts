import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { Actor } from '@/lib/auth/actor';
import { createSaleForActor } from '../sale/sale-transaction';
import { deleteStockMovementForActor, updateStockMovementForActor } from '../stock-movement/stock-movement-transaction';
import {
  approvePendingSaleForActor,
  countPendingSalesForActor,
  listPendingSalesForActor,
  rejectPendingSaleForActor,
  requestApprovalForActor,
  withdrawPendingSaleForActor,
} from './pending-sale-transaction';
import { appDb, ownerDb } from '../../../test/db-clients';

/**
 * #326: venta pendiente de aprobación from the web, against real PostgreSQL
 * with the application role (RLS). The rules live in the core and are covered
 * by HTTP in the API; this checks what the web's actions answer.
 */
const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid');
if (process.env.NODE_ENV !== 'test' || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
  throw new Error('test:db solo corre con NODE_ENV=test contra una base local descartable');
}

const db = ownerDb();
let tenant = '';
const app = appDb(() => tenant);
const TAG = `CI-326-${Date.now()}`;
let admin: Actor;
let owner: Actor;
let storeId: string;
let cashRegisterId: string;
let sellerId: string;
let cashId: string;
let scarceId: string;
const userIds: string[] = [];

before(async () => {
  const org = await db.organization.findFirstOrThrow({ where: { name: 'Pos Demo Org', isDeleted: false } });
  tenant = org.id;
  const store = await db.store.create({
    data: { organizationId: org.id, name: TAG, address: 'Prueba CI', saleNumberPrefix: 'T326' },
  });
  storeId = store.id;
  const adminUser = await db.user.create({
    data: { email: `${TAG.toLowerCase()}-admin@test.co`, name: `${TAG} Admin`, emailVerified: true },
  });
  const ownerUser = await db.user.create({
    data: { email: `${TAG.toLowerCase()}-owner@test.co`, name: `${TAG} Owner`, emailVerified: true },
  });
  userIds.push(adminUser.id, ownerUser.id);
  admin = { userId: adminUser.id, organizationId: org.id, role: 'ADMIN', storeId };
  owner = { userId: ownerUser.id, organizationId: org.id, role: 'OWNER', storeId: null };
  const register = await db.cashRegister.create({ data: { organizationId: org.id, storeId, name: `${TAG}-caja` } });
  cashRegisterId = register.id;
  await db.cashShift.create({ data: { organizationId: org.id, cashRegisterId, openedById: adminUser.id, base: 0 } });
  sellerId = (await db.seller.create({ data: { organizationId: org.id, name: `${TAG}-vendedor` } })).id;
  cashId = (await db.paymentMethod.findFirstOrThrow({ where: { organizationId: org.id, name: 'Efectivo' } })).id;
  scarceId = (
    await db.product.create({
      data: { organizationId: org.id, name: `${TAG} Panela`, costPrice: 1000, salePrice: 3000, currentStock: 1 },
    })
  ).id;
});

after(async () => {
  await db.auditLog.deleteMany({ where: { actorUserId: { in: userIds } } });
  await db.pendingSalePayment.deleteMany({ where: { pendingSale: { storeId } } });
  await db.pendingSaleItem.deleteMany({ where: { pendingSale: { storeId } } });
  await db.pendingSale.deleteMany({ where: { storeId } });
  await db.salePayment.deleteMany({ where: { sale: { storeId } } });
  await db.saleItem.deleteMany({ where: { sale: { storeId } } });
  await db.sale.deleteMany({ where: { storeId } });
  await db.stockMovement.deleteMany({ where: { productId: scarceId } });
  await db.cashShift.deleteMany({ where: { cashRegister: { storeId } } });
  await db.cashRegister.deleteMany({ where: { storeId } });
  await db.seller.deleteMany({ where: { id: sellerId } });
  await db.product.deleteMany({ where: { id: scarceId } });
  await db.user.deleteMany({ where: { id: { in: userIds } } });
  await db.store.deleteMany({ where: { id: storeId } });
  await db.$disconnect();
  await app.$disconnect();
});

const shortSale = () => ({
  saleData: { storeId, sellerId, status: 'PAID' as const },
  saleItems: [{ productId: scarceId, quantity: 3, unitPrice: 3000 }],
  salePayments: [{ paymentMethodId: cashId, amount: 9000 }],
});

test('el administrador envía la venta sin stock: queda pendiente con lo que falta y el stock no cambia', async () => {
  const res = await requestApprovalForActor(app, admin, shortSale());

  assert.equal(res.status, 201);
  assert.equal(res.data?.status, 'PENDING');
  assert.deepEqual(
    res.data?.shortages.map(({ requested, available }) => ({ requested, available })),
    [{ requested: 3, available: 1 }]
  );
  const product = await db.product.findUniqueOrThrow({ where: { id: scarceId } });
  assert.equal(product.currentStock, 1);
  assert.equal(await db.sale.count({ where: { storeId } }), 0);
});

test('el propietario no envía ventas para aprobación', async () => {
  const res = await requestApprovalForActor(app, owner, shortSale());
  assert.equal(res.status, 403);
  assert.equal(res.message, 'Solo un administrador envía una venta para aprobación');
});

test('el administrador ve sus pendientes y retira una: queda cancelada', async () => {
  const sent = await requestApprovalForActor(app, admin, shortSale());
  assert.ok(sent.data);

  const mine = await listPendingSalesForActor(app, admin);
  assert.ok(mine.data?.some((pending) => pending.id === sent.data?.id));

  const byOwner = await withdrawPendingSaleForActor(app, owner, sent.data.id);
  assert.equal(byOwner.status, 403);

  const res = await withdrawPendingSaleForActor(app, admin, sent.data.id);
  assert.equal(res.status, 200);
  assert.equal(res.data?.status, 'CANCELLED');
  assert.equal(res.data?.reason, 'Retirada por quien la pidió');

  const again = await withdrawPendingSaleForActor(app, admin, sent.data.id);
  assert.equal(again.status, 409);
});

test('otra organización no ve ni retira la pendiente', async () => {
  const sent = await requestApprovalForActor(app, admin, shortSale());
  assert.ok(sent.data);
  const stranger: Actor = { userId: owner.userId, organizationId: '00000000-0000-4000-8000-000000000326', role: 'OWNER', storeId: null };
  const previous = tenant;
  tenant = stranger.organizationId;
  try {
    const list = await listPendingSalesForActor(app, stranger);
    assert.equal(list.data?.some((pending) => pending.id === sent.data?.id), false);
    assert.equal((await withdrawPendingSaleForActor(app, stranger, sent.data.id)).status, 404);
  } finally {
    tenant = previous;
  }
});

// #327: the owner's bandeja. These go last: approving records a sale.

test('el propietario cuenta las que esperan y rechaza una: no se registra nada', async () => {
  const sent = await requestApprovalForActor(app, admin, shortSale());
  assert.ok(sent.data);
  const before = (await countPendingSalesForActor(app, owner)).data ?? 0;

  assert.equal((await rejectPendingSaleForActor(app, admin, sent.data.id)).status, 403);
  const res = await rejectPendingSaleForActor(app, owner, sent.data.id);

  assert.equal(res.status, 200);
  assert.equal(res.data?.status, 'REJECTED');
  assert.equal((await countPendingSalesForActor(app, owner)).data, before - 1);
  assert.equal(await db.sale.count({ where: { storeId } }), 0);
});

test('el propietario aprueba: se registra la venta y la entrada automática no se edita ni se borra', async () => {
  const sent = await requestApprovalForActor(app, admin, shortSale());
  assert.ok(sent.data);

  assert.equal((await approvePendingSaleForActor(app, admin, sent.data.id)).status, 403);
  const res = await approvePendingSaleForActor(app, owner, sent.data.id);

  assert.equal(res.status, 200);
  assert.equal(res.data?.status, 'APPROVED');
  assert.ok(res.data?.saleId);
  assert.equal((await approvePendingSaleForActor(app, owner, sent.data.id)).status, 409);
  assert.equal(await db.sale.count({ where: { storeId } }), 1);

  const entry = await db.stockMovement.findFirstOrThrow({ where: { reference: res.data.saleId, type: 'IN' } });
  assert.equal(entry.quantity, 2);
  const message = 'La entrada automática por venta sin stock no se puede cambiar ni eliminar';
  const edited = await updateStockMovementForActor(app, owner, entry.id, { reason: 'Otro motivo' });
  assert.deepEqual([edited.status, edited.message], [409, message]);
  const deleted = await deleteStockMovementForActor(app, owner, entry.id);
  assert.deepEqual([deleted.status, deleted.message], [409, message]);
  assert.equal((await db.stockMovement.findUniqueOrThrow({ where: { id: entry.id } })).reason, entry.reason);
});

// #328: the owner approves on the spot, from the popup of the sale screen.

test('el propietario vende sin stock: se le dice lo que falta y, si aprueba, se registra con su entrada', async () => {
  const register = await db.cashRegister.create({
    data: { organizationId: owner.organizationId, storeId, name: `${TAG}-caja-propietario` },
  });
  await db.cashShift.create({
    data: { organizationId: owner.organizationId, cashRegisterId: register.id, openedById: owner.userId, base: 0 },
  });
  await db.product.update({ where: { id: scarceId }, data: { currentStock: 1 } });
  const sales = await db.sale.count({ where: { storeId } });

  const asked = await createSaleForActor(app, owner, shortSale());

  assert.equal(asked.status, 400);
  assert.deepEqual(
    asked.stockShortages?.map(({ requested, available }) => ({ requested, available })),
    [{ requested: 3, available: 1 }]
  );
  assert.equal(await db.sale.count({ where: { storeId } }), sales);

  const res = await createSaleForActor(app, owner, { ...shortSale(), approveWithoutStock: true });

  assert.equal(res.status, 201);
  assert.ok(res.data);
  const entry = await db.stockMovement.findFirstOrThrow({ where: { reference: res.data.id, type: 'IN' } });
  assert.equal(entry.quantity, 2);
  const record = await db.pendingSale.findFirstOrThrow({ where: { saleId: res.data.id } });
  assert.deepEqual(
    [record.status, record.requestedById, record.resolvedById],
    ['APPROVED', owner.userId, owner.userId]
  );
});

test('el administrador no aprueba su propia venta sin stock', async () => {
  const res = await createSaleForActor(app, admin, { ...shortSale(), approveWithoutStock: true });

  assert.deepEqual([res.status, res.message], [403, 'Solo el propietario aprueba una venta sin stock']);
});
