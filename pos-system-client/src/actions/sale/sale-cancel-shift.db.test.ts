import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { PrismaClient } from '@pos/core/prisma/client';
import { expectedCash } from '@pos/core/shift-cash';
import type { Actor } from '@/lib/auth/actor';
import {
  closeShiftForActor,
  countShiftCloseForActor,
  getShiftReportForActor,
  openShiftForActor,
} from '../shift/shift-transaction';
import { cancelSaleForActor, createSaleForActor } from './sale-transaction';
import { appDb, ownerDb } from '../../../test/db-clients';

/**
 * CC-POS-42 (#80): anulaciones y devoluciones según el turno, contra
 * PostgreSQL real (`pnpm test:db`). Un turno cerrado no se toca (ADR 0001): el
 * administrador solo anula en su turno abierto y el propietario anula ventas de
 * turnos cerrados con una devolución en su turno abierto.
 */
const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid');
if (process.env.NODE_ENV !== 'test' || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
  throw new Error('test:db solo corre con NODE_ENV=test contra una base local descartable');
}

const db = ownerDb();
// The code under test connects like the app does: application role + tenant (#26).
const app = appDb(() => organizationId);
const TAG = `CI-80-${Date.now()}`;

let organizationId: string;
let storeId: string;
let registerIds: string[];
let cashId: string;
let cardId: string;
let productId: string;
let sellerId: string;
let userIds: string[];
let admin: Actor;
let otherAdmin: Actor;
let owner: Actor;

before(async () => {
  const org = await db.organization.create({ data: { name: TAG, email: `${TAG}@pos.test` } });
  organizationId = org.id;
  storeId = (
    await db.store.create({
      data: { organizationId, name: `${TAG}-tienda`, address: 'Calle 80', saleNumberPrefix: 'T80' },
    })
  ).id;
  registerIds = [];
  for (let index = 0; index < 4; index++) {
    registerIds.push(
      (await db.cashRegister.create({ data: { organizationId, storeId, name: `${TAG}-caja-${index}` } })).id
    );
  }
  cashId = (await db.paymentMethod.create({ data: { organizationId, name: `${TAG}-efectivo`, type: 'CASH' } })).id;
  cardId = (await db.paymentMethod.create({ data: { organizationId, name: `${TAG}-tarjeta`, type: 'CARD' } })).id;
  productId = (
    await db.product.create({
      data: { organizationId, name: `${TAG}-producto`, costPrice: 500, salePrice: 1000, currentStock: 500 },
    })
  ).id;
  sellerId = (await db.seller.create({ data: { organizationId, name: `${TAG}-vendedor` } })).id;

  userIds = [];
  const make = async (key: string, role: 'ADMIN' | 'OWNER'): Promise<Actor> => {
    const user = await db.user.create({
      data: { email: `${TAG.toLowerCase()}-${key}@test.co`, name: `${TAG} ${key}`, emailVerified: true },
    });
    userIds.push(user.id);
    return { userId: user.id, organizationId, role, storeId: role === 'ADMIN' ? storeId : null };
  };
  admin = await make('admin', 'ADMIN');
  otherAdmin = await make('otro', 'ADMIN');
  owner = await make('owner', 'OWNER');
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

const open = async (actor: Actor, registerIndex: number, base = 100_000) => {
  const result = await openShiftForActor(app, actor, { cashRegisterId: registerIds[registerIndex], base });
  assert.equal(result.status, 201, result.message);
  return result.data!.id;
};

const close = async (actor: Actor, shiftId: string, countedCash: number) => {
  const counted = await countShiftCloseForActor(app, actor, shiftId, { countedCash });
  assert.equal(counted.status, 200, counted.message);
  const result = await closeShiftForActor(app, actor, shiftId, { note: 'prueba' });
  assert.equal(result.status, 200, result.message);
  return result.data!;
};

const sell = async (actor: Actor, cash: number, card = 0) => {
  const total = cash + card;
  const result = await createSaleForActor(app, actor, {
    saleData: { storeId, sellerId, status: 'PAID' },
    saleItems: [{ productId, quantity: total / 1000, unitPrice: 1000 }],
    salePayments: [
      ...(cash ? [{ paymentMethodId: cashId, amount: cash }] : []),
      ...(card ? [{ paymentMethodId: cardId, amount: card }] : []),
    ],
  });
  assert.equal(result.status, 201, result.message);
  return result.data!.id;
};

const stock = async () => (await db.product.findUniqueOrThrow({ where: { id: productId } })).currentStock;
/** Expected cash of an open shift, without counting it (a count is final). */
const expectedOf = async (shiftId: string) =>
  Number(await expectedCash(db, await db.cashShift.findUniqueOrThrow({ where: { id: shiftId } })));

test('el administrador anula una venta de su turno abierto: el efectivo sale del esperado y el stock vuelve', async () => {
  const shiftId = await open(admin, 0, 100_000);
  const stockBefore = await stock();
  const saleId = await sell(admin, 10_000);
  assert.equal(await expectedOf(shiftId), 110_000);

  const result = await cancelSaleForActor(app, admin, saleId, 'error de digitación');
  assert.equal(result.status, 200, result.message);
  assert.equal(result.data!.status, 'CANCELLED');
  assert.equal(await expectedOf(shiftId), 100_000);
  assert.equal(await stock(), stockBefore);
  assert.equal(await db.cashMovement.count({ where: { shiftId } }), 0, 'no hay devolución en el mismo turno');

  const report = await close(admin, shiftId, 100_000);
  assert.deepEqual(
    report.cancelledSales.map((sale) => [sale.id, Number(sale.total), sale.afterClose]),
    [[saleId, 10_000, false]]
  );
  assert.equal(report.salesCount, 0);
  assert.deepEqual(report.paymentTotals, []);
});

test('el administrador no puede anular una venta de un turno cerrado ni de un turno ajeno', async () => {
  const closedShift = await open(admin, 0, 50_000);
  const closedSale = await sell(admin, 5_000);
  await close(admin, closedShift, 55_000);

  const otherShift = await open(otherAdmin, 1, 1_000);
  const otherSale = await sell(otherAdmin, 2_000);
  const adminShift = await open(admin, 0, 0);
  const stockBefore = await stock();

  const onClosed = await cancelSaleForActor(app, admin, closedSale, 'no debería');
  assert.equal(onClosed.status, 403, onClosed.message);
  assert.match(onClosed.message, /turno cerrado/i);
  const onOther = await cancelSaleForActor(app, admin, otherSale, 'no debería');
  assert.equal(onOther.status, 403, onOther.message);

  assert.equal((await db.sale.findUniqueOrThrow({ where: { id: closedSale } })).status, 'PAID');
  assert.equal((await db.sale.findUniqueOrThrow({ where: { id: otherSale } })).status, 'PAID');
  assert.equal(await stock(), stockBefore);
  assert.equal(await db.cashMovement.count({ where: { shiftId: adminShift } }), 0);
  await close(admin, adminShift, 0);
  await close(otherAdmin, otherShift, 3_000);
});

test('el propietario anula una venta de un turno cerrado: devolución en su turno abierto y el cierre queda intacto', async () => {
  const closedShift = await open(admin, 0, 100_000);
  const saleId = await sell(admin, 10_000, 4_000);
  const closedReport = await close(admin, closedShift, 110_000);
  assert.equal(Number(closedReport.shift.expectedCash), 110_000);
  const stockBefore = await stock();

  const ownerShift = await open(owner, 2, 20_000);
  const result = await cancelSaleForActor(app, owner, saleId, 'cliente devolvió todo');
  assert.equal(result.status, 200, result.message);
  assert.equal(result.data!.status, 'CANCELLED');
  assert.equal(await stock(), stockBefore + 14);

  // La devolución es por lo cobrado en efectivo, en el turno abierto del propietario.
  const refunds = await db.cashMovement.findMany({ where: { saleId } });
  assert.deepEqual(
    refunds.map((m) => [m.type, Number(m.amount), m.shiftId, m.createdById]),
    [['REFUND', 10_000, ownerShift, owner.userId]]
  );
  assert.equal(await expectedOf(ownerShift), 10_000);

  // El turno cerrado no cambia: mismos números y la venta anulada se informa aparte.
  const after = await getShiftReportForActor(app, owner, closedShift);
  assert.equal(after.status, 200, after.message);
  assert.equal(after.data!.shift.status, 'CLOSED');
  assert.equal(Number(after.data!.shift.expectedCash), 110_000);
  assert.equal(Number(after.data!.shift.countedCash), 110_000);
  assert.equal(after.data!.salesCount, 1);
  assert.deepEqual(
    after.data!.paymentTotals.map((p) => [p.type, Number(p.total)]).sort(),
    [['CARD', 4_000], ['CASH', 10_000]]
  );
  assert.deepEqual(
    after.data!.cancelledSales.map((sale) => [sale.id, Number(sale.total), sale.afterClose]),
    [[saleId, 14_000, true]]
  );

  // El reporte del turno del propietario muestra la devolución.
  const ownerClose = await close(owner, ownerShift, 10_000);
  assert.deepEqual(
    ownerClose.movements.map((m) => [m.type, Number(m.amount)]),
    [['REFUND', 10_000]]
  );
  assert.equal(Number(ownerClose.shift.expectedCash), 10_000);

  // Una segunda anulación no duplica la devolución.
  const again = await cancelSaleForActor(app, owner, saleId, 'otra vez');
  assert.equal(again.status, 400, again.message);
  assert.equal(await db.cashMovement.count({ where: { saleId } }), 1);
});

test('sin turno abierto, anular una venta de un turno cerrado falla sin dejar nada guardado', async () => {
  const closedShift = await open(admin, 3, 1_000);
  const saleId = await sell(admin, 3_000);
  await close(admin, closedShift, 4_000);
  const stockBefore = await stock();
  const movementsBefore = await db.cashMovement.count({ where: { organizationId } });

  const result = await cancelSaleForActor(app, owner, saleId, 'sin caja');
  assert.equal(result.status, 409, result.message);
  assert.match(result.message, /turno abierto/i);

  const sale = await db.sale.findUniqueOrThrow({ where: { id: saleId } });
  assert.equal(sale.status, 'PAID');
  assert.equal(sale.cancelledAt, null);
  assert.equal(sale.notes, null);
  assert.equal(await stock(), stockBefore);
  assert.equal(await db.cashMovement.count({ where: { organizationId } }), movementsBefore);
});

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Holds FOR UPDATE on a shift (what closing does) until `release()`; `then` runs while held. */
const holdingShiftLock = async (shiftId: string, whileHeld: (tx: PrismaClient) => Promise<void>) => {
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  let locked!: () => void;
  const lockedSignal = new Promise<void>((resolve) => (locked = resolve));
  const holder = db.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "cash_shifts" WHERE "id" = ${shiftId}::uuid FOR UPDATE`;
      locked();
      await released;
      await whileHeld(tx as unknown as PrismaClient);
    },
    { timeout: 30000 }
  );
  await lockedSignal;
  return { release, done: holder };
};

test('anular espera a un cierre de turno en curso y vuelve a comprobar la regla del administrador', async () => {
  const shiftId = await open(admin, 0, 10_000);
  const saleId = await sell(admin, 2_000);
  const stockBefore = await stock();

  // El cierre tiene el turno bloqueado: la anulación debe esperar y, al verlo cerrado, negarse.
  const hold = await holdingShiftLock(shiftId, async (tx) => {
    await tx.$executeRaw`
      UPDATE "cash_shifts"
      SET "status" = 'CLOSED', "closed_by_id" = ${admin.userId}::uuid, "closed_at" = now(),
          "counted_cash" = 12000, "expected_cash" = 12000
      WHERE "id" = ${shiftId}::uuid`;
  });
  let settled = false;
  const cancelling = cancelSaleForActor(app, admin, saleId, 'carrera con el cierre').then((result) => {
    settled = true;
    return result;
  });
  await sleep(500);
  assert.equal(settled, false, 'la anulación debe esperar al cierre');
  hold.release();
  await hold.done;

  const result = await cancelling;
  assert.equal(result.status, 403, result.message);
  assert.equal((await db.sale.findUniqueOrThrow({ where: { id: saleId } })).status, 'PAID');
  assert.equal(await stock(), stockBefore, "la venta no se anuló: el stock no vuelve");
  const ownerShift = await open(owner, 2, 0);
  await close(owner, ownerShift, 0);
});

test('el propietario espera a que otro cierre termine antes de calcular la devolución', async () => {
  const closedShift = await open(admin, 0, 5_000);
  const saleId = await sell(admin, 1_000);
  await close(admin, closedShift, 6_000);
  const ownerShift = await open(owner, 2, 0);

  const hold = await holdingShiftLock(closedShift, async () => {});
  let settled = false;
  const cancelling = cancelSaleForActor(app, owner, saleId, 'espera al turno').then((result) => {
    settled = true;
    return result;
  });
  await sleep(500);
  assert.equal(settled, false, 'la anulación debe esperar el bloqueo del turno de la venta');
  hold.release();
  await hold.done;

  const result = await cancelling;
  assert.equal(result.status, 200, result.message);
  assert.equal(await db.cashMovement.count({ where: { saleId } }), 1);
  await close(owner, ownerShift, 1_000);
});

test('anular espera a un abono en curso: mismo orden venta → turno, sin bloqueo mutuo', async () => {
  const ownerShift = await open(owner, 3, 5_000);
  const saleId = await sell(owner, 1_000);
  const stockBefore = await stock();

  // Un abono toma primero la venta y luego el turno (FOR UPDATE), como sale-payment-transaction.
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  let held!: () => void;
  const heldSignal = new Promise<void>((resolve) => (held = resolve));
  const payment = db.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "sales" WHERE "id" = ${saleId}::uuid FOR UPDATE`;
      held();
      await released;
      await tx.$queryRaw`SELECT "id" FROM "cash_shifts" WHERE "id" = ${ownerShift}::uuid FOR UPDATE`;
    },
    { timeout: 30000 }
  );
  await heldSignal;

  let settled = false;
  const cancelling = cancelSaleForActor(app, owner, saleId, 'carrera con el abono').then((result) => {
    settled = true;
    return result;
  });
  await sleep(500);
  assert.equal(settled, false, 'la anulación debe esperar el bloqueo de la venta');
  release();
  await payment; // con otro orden, PostgreSQL abortaría una de las dos por bloqueo mutuo

  const result = await cancelling;
  assert.equal(result.status, 200, result.message);
  assert.equal(await stock(), stockBefore + 1);
  await close(owner, ownerShift, 5_000);
});
