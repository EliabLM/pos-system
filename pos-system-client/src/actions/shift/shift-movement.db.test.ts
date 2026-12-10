import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { Actor } from '@/lib/auth/actor';
import { createSaleForActor } from '../sale/sale-transaction';
import {
  closeShiftForActor,
  countShiftCloseForActor,
  openShiftForActor,
  recordShiftMovementForActor,
} from './shift-transaction';
import { appDb, ownerDb } from '../../../test/db-clients';

/**
 * CC-POS-40 (#78): retiros e ingresos del turno contra PostgreSQL real
 * (`pnpm test:db`). Un retiro baja el efectivo esperado, un ingreso lo sube y
 * ambos aparecen en el reporte de cierre con su motivo.
 */
const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid');
if (process.env.NODE_ENV !== 'test' || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
  throw new Error('test:db solo corre con NODE_ENV=test contra una base local descartable');
}

const db = ownerDb();
// The code under test connects like the app does: application role + tenant (#26).
const app = appDb(() => organizationId);
const TAG = `CI-78-${Date.now()}`;

let organizationId: string;
let storeId: string;
let registerIds: string[];
let cashId: string;
let productId: string;
let sellerId: string;
let userIds: string[];

type TestActor = Actor & { key: string };

const actors = new Map<string, TestActor>();
const actor = (key: string): TestActor => {
  const found = actors.get(key);
  if (!found) throw new Error(`actor ${key} no existe`);
  return found;
};

before(async () => {
  const org = await db.organization.create({ data: { name: TAG, email: `${TAG}@pos.test` } });
  organizationId = org.id;
  const store = await db.store.create({
    data: { organizationId, name: `${TAG}-tienda`, address: 'Calle 78', saleNumberPrefix: 'T78' },
  });
  storeId = store.id;

  registerIds = [];
  for (let index = 0; index < 4; index++) {
    const register = await db.cashRegister.create({
      data: { organizationId, storeId, name: `${TAG}-caja-${index}` },
    });
    registerIds.push(register.id);
  }

  const cash = await db.paymentMethod.create({
    data: { organizationId, name: `${TAG}-efectivo`, type: 'CASH' },
  });
  cashId = cash.id;

  const product = await db.product.create({
    data: {
      organizationId,
      name: `${TAG}-producto`,
      costPrice: 500,
      salePrice: 1000,
      currentStock: 500,
    },
  });
  productId = product.id;

  const seller = await db.seller.create({ data: { organizationId, name: `${TAG}-vendedor` } });
  sellerId = seller.id;

  userIds = [];
  for (let index = 0; index < 2; index++) {
    const user = await db.user.create({
      data: {
        email: `${TAG.toLowerCase()}-${index}@test.co`,
        name: `${TAG} ${index}`,
        emailVerified: true,
      },
    });
    userIds.push(user.id);
    actors.set(`u${index + 1}`, {
      key: `u${index + 1}`,
      userId: user.id,
      organizationId,
      role: 'ADMIN',
      storeId,
    });
  }
});

after(async () => {
  await db.cashMovement.deleteMany({ where: { organizationId } });
  await db.salePayment.deleteMany({ where: { sale: { organizationId } } });
  await db.saleItem.deleteMany({ where: { sale: { organizationId } } });
  await db.sale.deleteMany({ where: { organizationId } });
  await db.stockMovement.deleteMany({ where: { organizationId } });
  await db.cashShift.deleteMany({ where: { organizationId } });
  await db.cashRegister.deleteMany({ where: { organizationId } });
  await db.paymentMethod.deleteMany({ where: { organizationId } });
  await db.product.deleteMany({ where: { id: productId } });
  await db.seller.deleteMany({ where: { organizationId } });
  await db.user.deleteMany({ where: { id: { in: userIds } } });
  await db.store.deleteMany({ where: { organizationId } });
  await db.organization.deleteMany({ where: { id: organizationId } });
  await app.$disconnect();
  await db.$disconnect();
});

const open = (key: string, registerId: string, base = 100_000) =>
  openShiftForActor(app, actor(key), { cashRegisterId: registerId, base });

const sell = (key: string, total: number) =>
  createSaleForActor(app, actor(key), {
    saleData: { storeId, sellerId, status: 'PAID' },
    saleItems: [{ productId, quantity: total / 1000, unitPrice: 1000 }],
    salePayments: [{ paymentMethodId: cashId, amount: total }],
  });

const movement = (
  key: string,
  shiftId: string,
  type: 'WITHDRAWAL' | 'DEPOSIT',
  amount: number,
  reason: string
) => recordShiftMovementForActor(app, actor(key), shiftId, { type, amount, reason });

test('un retiro baja y un ingreso sube el efectivo esperado, y el reporte los lista con su motivo', async () => {
  const opened = await open('u1', registerIds[0], 100_000);
  assert.equal(opened.status, 201, opened.message);
  const shiftId = opened.data!.id;

  const sale = await sell('u1', 10_000);
  assert.equal(sale.status, 201, sale.message);

  const withdrawal = await movement('u1', shiftId, 'WITHDRAWAL', 30_000, 'Llevar a la caja fuerte');
  assert.equal(withdrawal.status, 201, withdrawal.message);
  assert.equal(withdrawal.data!.type, 'WITHDRAWAL');
  assert.equal(Number(withdrawal.data!.amount), 30_000);

  const deposit = await movement('u1', shiftId, 'DEPOSIT', 5_000, 'Cambio que trae el propietario');
  assert.equal(deposit.status, 201, deposit.message);
  assert.equal(deposit.data!.type, 'DEPOSIT');

  // Esperado = base 100.000 + efectivo 10.000 - retiro 30.000 + ingreso 5.000
  const preview = await countShiftCloseForActor(app, actor('u1'), shiftId, { countedCash: 85_000 });
  assert.equal(preview.status, 200, preview.message);
  assert.equal(Number(preview.data!.expectedCash), 85_000);
  assert.equal(Number(preview.data!.difference), 0);

  const closed = await closeShiftForActor(app, actor('u1'), shiftId, {});
  assert.equal(closed.status, 200, closed.message);
  assert.equal(Number(closed.data!.shift.expectedCash), 85_000);

  assert.deepEqual(
    closed.data!.movements.map((entry) => [entry.type, Number(entry.amount), entry.reason]),
    [
      ['WITHDRAWAL', 30_000, 'Llevar a la caja fuerte'],
      ['DEPOSIT', 5_000, 'Cambio que trae el propietario'],
    ]
  );
});

test('un retiro mayor que el efectivo esperado del momento falla y no se guarda', async () => {
  const opened = await open('u2', registerIds[1], 1_000);
  assert.equal(opened.status, 201, opened.message);
  const shiftId = opened.data!.id;

  const tooMuch = await movement('u2', shiftId, 'WITHDRAWAL', 1_000.01, 'No alcanza');
  assert.equal(tooMuch.status, 400, tooMuch.message);
  assert.match(tooMuch.message, /efectivo esperado/i);

  const exact = await movement('u2', shiftId, 'WITHDRAWAL', 1_000, 'Deja la caja en cero');
  assert.equal(exact.status, 201, exact.message);

  const negative = await movement('u2', shiftId, 'WITHDRAWAL', 0.01, 'Ya no hay efectivo');
  assert.equal(negative.status, 400, negative.message);

  assert.equal(await db.cashMovement.count({ where: { shiftId } }), 1);
  const preview = await countShiftCloseForActor(app, actor('u2'), shiftId, { countedCash: 0 });
  assert.equal(preview.status, 200, preview.message);
  assert.equal(Number(preview.data!.expectedCash), 0);

  const closed = await closeShiftForActor(app, actor('u2'), shiftId, {});
  assert.equal(closed.status, 200, closed.message);
});

test('sin motivo, en un turno ajeno o en un turno cerrado el movimiento falla', async () => {
  const opened = await open('u1', registerIds[2], 5_000);
  assert.equal(opened.status, 201, opened.message);
  const shiftId = opened.data!.id;

  const noReason = await movement('u1', shiftId, 'DEPOSIT', 100, '   ');
  assert.equal(noReason.status, 400, noReason.message);
  assert.match(noReason.message, /motivo/i);

  const otherUser = await movement('u2', shiftId, 'DEPOSIT', 100, 'Ajeno');
  assert.equal(otherUser.status, 403, otherUser.message);
  assert.match(otherUser.message, /responsable/i);

  await countShiftCloseForActor(app, actor('u1'), shiftId, { countedCash: 5_000 });
  const closed = await closeShiftForActor(app, actor('u1'), shiftId, {});
  assert.equal(closed.status, 200, closed.message);

  const afterClose = await movement('u1', shiftId, 'DEPOSIT', 100, 'Tarde');
  assert.equal(afterClose.status, 409, afterClose.message);
  assert.match(afterClose.message, /cerrado/i);
  assert.equal(await db.cashMovement.count({ where: { shiftId } }), 0);
});

test('dos retiros simultáneos no pueden dejar el efectivo esperado en negativo', async () => {
  const opened = await open('u2', registerIds[3], 1_000);
  assert.equal(opened.status, 201, opened.message);
  const shiftId = opened.data!.id;

  const results = await Promise.all([
    movement('u2', shiftId, 'WITHDRAWAL', 600, 'Primero'),
    movement('u2', shiftId, 'WITHDRAWAL', 600, 'Segundo'),
  ]);
  assert.equal(results.filter((result) => result.status === 201).length, 1, results.map((r) => r.message).join(' | '));
  assert.equal(results.filter((result) => result.status === 400).length, 1);

  const movements = await db.cashMovement.findMany({ where: { shiftId } });
  assert.equal(movements.length, 1);
  const preview = await countShiftCloseForActor(app, actor('u2'), shiftId, { countedCash: 400 });
  assert.equal(preview.status, 200, preview.message);
  assert.equal(Number(preview.data!.expectedCash), 400);

  const closed = await closeShiftForActor(app, actor('u2'), shiftId, {});
  assert.equal(closed.status, 200, closed.message);
});

test('la base rechaza movimientos de un turno cerrado, sin monto o sin motivo', async () => {
  const closed = await db.cashShift.findFirstOrThrow({
    where: { organizationId, status: 'CLOSED', openedById: actor('u1').userId },
    orderBy: { closedAt: 'desc' },
  });
  await assert.rejects(
    db.cashMovement.create({
      data: {
        organizationId,
        shiftId: closed.id,
        type: 'DEPOSIT',
        amount: 1,
        reason: 'Tarde',
        createdById: actor('u1').userId,
      },
    }),
    /cerrado/i
  );

  const opened = await open('u1', registerIds[0], 100);
  assert.equal(opened.status, 201, opened.message);
  const shiftId = opened.data!.id;

  await assert.rejects(
    db.cashMovement.create({
      data: {
        organizationId,
        shiftId,
        type: 'DEPOSIT',
        amount: 0,
        reason: 'Monto cero',
        createdById: actor('u1').userId,
      },
    }),
    /cash_movements_amount_check/i
  );
  await assert.rejects(
    db.cashMovement.create({
      data: {
        organizationId,
        shiftId,
        type: 'DEPOSIT',
        amount: 1,
        reason: '   ',
        createdById: actor('u1').userId,
      },
    }),
    /cash_movements_reason_check/i
  );

  await countShiftCloseForActor(app, actor('u1'), shiftId, { countedCash: 100 });
  const closedAgain = await closeShiftForActor(app, actor('u1'), shiftId, {});
  assert.equal(closedAgain.status, 200, closedAgain.message);
});
