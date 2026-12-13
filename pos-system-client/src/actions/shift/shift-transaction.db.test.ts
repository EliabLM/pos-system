import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Prisma } from '@pos/core/prisma/client';
import { removeMember } from '@pos/core/users';
import type { Actor } from '@/lib/auth/actor';
import { createSaleForActor } from '../sale/sale-transaction';
import {
  closeShiftForActor,
  countShiftCloseForActor,
  getMyOpenShiftForActor,
  openShiftForActor,
} from './shift-transaction';
import { appDb, ownerDb } from '../../../test/db-clients';

const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid');
if (process.env.NODE_ENV !== 'test' || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
  throw new Error('test:db solo corre con NODE_ENV=test contra una base local descartable');
}

const db = ownerDb();
const app = appDb(() => organizationId);
const TAG = `CI-77-${Date.now()}`;

let organizationId: string;
let storeId: string;
let otherStoreId: string;
let registerIds: string[];
let otherRegisterId: string;
let cashId: string;
let cardId: string;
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
    data: { organizationId, name: `${TAG}-A`, address: 'Calle A', saleNumberPrefix: 'T77' },
  });
  storeId = store.id;
  const otherStore = await db.store.create({
    data: { organizationId, name: `${TAG}-B`, address: 'Calle B', saleNumberPrefix: 'T78' },
  });
  otherStoreId = otherStore.id;

  registerIds = [];
  for (let index = 0; index < 5; index++) {
    const register = await db.cashRegister.create({
      data: { organizationId, storeId, name: `${TAG}-caja-${index}` },
    });
    registerIds.push(register.id);
  }
  const otherRegister = await db.cashRegister.create({
    data: { organizationId, storeId: otherStoreId, name: `${TAG}-caja-B` },
  });
  otherRegisterId = otherRegister.id;

  const cash = await db.paymentMethod.create({
    data: { organizationId, name: `${TAG}-efectivo`, type: 'CASH' },
  });
  cashId = cash.id;
  const card = await db.paymentMethod.create({
    data: { organizationId, name: `${TAG}-tarjeta`, type: 'CARD' },
  });
  cardId = card.id;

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
  for (let index = 0; index < 6; index++) {
    const user = await db.user.create({
      data: { email: `${TAG.toLowerCase()}-${index}@test.co`, name: `${TAG} ${index}`, emailVerified: true },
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
  await db.salePayment.deleteMany({ where: { sale: { organizationId } } });
  await db.saleItem.deleteMany({ where: { sale: { organizationId } } });
  await db.sale.deleteMany({ where: { organizationId } });
  await db.stockMovement.deleteMany({ where: { organizationId } });
  await db.cashShift.deleteMany({ where: { organizationId } });
  await db.cashRegister.deleteMany({ where: { organizationId } });
  await db.paymentMethod.deleteMany({ where: { organizationId } });
  await db.product.deleteMany({ where: { id: productId } });
  await db.seller.deleteMany({ where: { organizationId } });
  await db.membership.deleteMany({ where: { organizationId } });
  await db.user.deleteMany({ where: { id: { in: userIds } } });
  await db.store.deleteMany({ where: { organizationId } });
  await db.organization.deleteMany({ where: { id: organizationId } });
  await app.$disconnect();
  await db.$disconnect();
});

const open = (key: string, registerId: string, base = 100_000) =>
  openShiftForActor(app, actor(key), { cashRegisterId: registerId, base });

const sell = (key: string, paymentMethodId: string, amount: number) =>
  createSaleForActor(app, actor(key), {
    saleData: { storeId, sellerId, status: 'PAID' },
    saleItems: [{ productId, quantity: 1, unitPrice: amount }],
    salePayments: [{ paymentMethodId, amount }],
  });

test('abrir, vender en efectivo y con tarjeta y cerrar da el esperado y el descuadre correctos', async () => {
  const opened = await open('u1', registerIds[0]);
  assert.equal(opened.status, 201, opened.message);
  const shiftId = opened.data!.id;

  const cashSale = await sell('u1', cashId, 1000);
  assert.equal(cashSale.status, 201, cashSale.message);
  assert.equal(cashSale.data!.shiftId, shiftId);
  const cardSale = await sell('u1', cardId, 1000);
  assert.equal(cardSale.status, 201, cardSale.message);

  const savedPayments = await db.salePayment.findMany({ where: { shiftId }, orderBy: { amount: 'asc' } });
  assert.deepEqual(savedPayments.map((payment) => payment.shiftId), [shiftId, shiftId]);

  const preview = await countShiftCloseForActor(app, actor('u1'), shiftId, { countedCash: 100_500 });
  assert.equal(preview.status, 200, preview.message);
  assert.equal(Number(preview.data!.expectedCash), 101_000);
  assert.equal(Number(preview.data!.difference), -500);

  const withoutNote = await closeShiftForActor(app, actor('u1'), shiftId, {});
  assert.equal(withoutNote.status, 400);
  assert.match(withoutNote.message, /nota/i);
  assert.equal((await db.cashShift.findUniqueOrThrow({ where: { id: shiftId } })).status, 'CLOSING');

  const closed = await closeShiftForActor(app, actor('u1'), shiftId, { note: 'Faltante de 500' });
  assert.equal(closed.status, 200, closed.message);
  assert.equal(Number(closed.data!.shift.expectedCash), 101_000);
  assert.equal(Number(closed.data!.shift.countedCash), 100_500);
  assert.equal(Number(closed.data!.shift.difference), -500);
  assert.equal(closed.data!.shift.closingNote, 'Faltante de 500');
  assert.equal(closed.data!.salesCount, 2);
  assert.deepEqual(
    closed.data!.paymentTotals.map((payment) => [payment.type, Number(payment.total)]).sort(),
    [['CARD', 1000], ['CASH', 1000]]
  );
});

test('dos aperturas simultáneas en la misma caja: solo una gana y una persona no abre dos turnos', async () => {
  const results = await Promise.all([open('u1', registerIds[1]), open('u2', registerIds[1])]);
  const winners = results.filter((result) => result.status === 201);
  assert.equal(winners.length, 1, results.map((result) => `${result.status} ${result.message}`).join(' | '));
  assert.equal(results.filter((result) => result.status === 409).length, 1);

  const winnerKey = winners[0] === results[0] ? 'u1' : 'u2';
  const secondCaja = await open(winnerKey, registerIds[2]);
  assert.equal(secondCaja.status, 409, secondCaja.message);
  assert.match(secondCaja.message, /turno abierto/i);
});

test('vender sin turno abierto falla sin dejar venta, pago, stock ni consecutivo', async () => {
  const salesBefore = await db.sale.count({ where: { organizationId } });
  const paymentsBefore = await db.salePayment.count({ where: { sale: { organizationId } } });
  const counterBefore = (await db.store.findUniqueOrThrow({ where: { id: storeId } })).lastSaleNumber;
  const stockBefore = (await db.product.findUniqueOrThrow({ where: { id: productId } })).currentStock;

  const result = await sell('u3', cashId, 1000);
  assert.equal(result.status, 409, result.message);
  assert.match(result.message, /turno/i);

  assert.equal(await db.sale.count({ where: { organizationId } }), salesBefore);
  assert.equal(await db.salePayment.count({ where: { sale: { organizationId } } }), paymentsBefore);
  assert.equal((await db.product.findUniqueOrThrow({ where: { id: productId } })).currentStock, stockBefore);
  assert.equal((await db.store.findUniqueOrThrow({ where: { id: storeId } })).lastSaleNumber, counterBefore);
});

test('la base propuesta es lo contado en el último cierre de la caja; una base distinta queda anotada', async () => {
  const first = await open('u4', registerIds[3], 50_000);
  assert.equal(first.status, 201, first.message);
  const counted = await countShiftCloseForActor(app, actor('u4'), first.data!.id, { countedCash: 30_000 });
  assert.equal(counted.status, 200, counted.message);
  const closed = await closeShiftForActor(app, actor('u4'), first.data!.id, { note: 'Base menor' });
  assert.equal(closed.status, 200, closed.message);

  const second = await open('u4', registerIds[3], 35_000);
  assert.equal(second.status, 201, second.message);
  assert.equal(Number(second.data!.proposedBase), 30_000);
  assert.equal(Number(second.data!.base), 35_000);
  assert.equal(Number(second.data!.baseDifference), 5000);
});

const whileHolding = async (hold: (tx: Prisma.TransactionClient) => Promise<unknown>, ...operations: (() => Promise<unknown>)[]) => {
  const running: Promise<unknown>[] = [];
  await db.$transaction(
    async (tx) => {
      await hold(tx);
      for (const operation of operations) {
        running.push(operation());
        for (let attempt = 0; ; attempt++) {
          const [{ waiting }] = await db.$queryRaw<{ waiting: number }[]>`
            SELECT count(*)::int AS waiting FROM pg_stat_activity
            WHERE datname = current_database() AND wait_event_type = 'Lock'`;
          if (waiting >= running.length) break;
          if (attempt > 500) throw new Error(`no hay ${running.length} operaciones esperando un bloqueo`);
          await sleep(10);
        }
      }
    },
    { timeout: 20_000 }
  );
  await Promise.allSettled(running);
};

test('abrir desde la web a la vez que la baja nunca deja un turno abierto de una cuenta dada de baja (#531)', async () => {
  const { userId } = actor('u6');
  const owner = await db.user.create({ data: { email: `${TAG.toLowerCase()}-dueno@test.co`, name: `${TAG} dueño` } });
  userIds.push(owner.id);
  await db.membership.createMany({
    data: [
      { organizationId, userId, role: 'ADMIN', defaultStoreId: storeId },
      { organizationId, userId: owner.id, role: 'OWNER' },
    ],
  });
  const ownerActor: Actor = { userId: owner.id, organizationId, role: 'OWNER', storeId: null };
  const remove = () =>
    removeMember(app, ownerActor, userId).then(
      () => 'dada de baja',
      (error: Error) => error.message
    );
  let opened: Awaited<ReturnType<typeof open>> | undefined;
  let removal: string | undefined;
  const opening = async () => (opened = await open('u6', registerIds[4]));

  await whileHolding(
    (tx) => tx.$queryRaw`SELECT id FROM cash_registers WHERE id = ${registerIds[4]}::uuid FOR UPDATE`,
    opening,
    async () => (removal = await remove())
  );
  assert.equal(opened?.status, 201, opened?.message);
  assert.equal(removal, 'No se puede eliminar el usuario. Tiene un turno sin cerrar: primero hay que cerrarlo');
  assert.equal((await db.user.findUniqueOrThrow({ where: { id: userId } })).isDeleted, false);

  await db.cashShift.delete({ where: { id: opened!.data!.id } });
  await whileHolding(
    async (tx) => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
      await tx.user.update({ where: { id: userId }, data: { isDeleted: true, deletedAt: new Date() } });
    },
    opening
  );
  assert.equal(opened?.status, 403, opened?.message);
  assert.equal(opened?.message, 'Esta cuenta está dada de baja y no puede abrir un turno');
  assert.equal(await db.cashShift.count({ where: { openedById: userId } }), 0);
});

test('cualquier escritura sobre un turno cerrado falla', async () => {
  const shift = await db.cashShift.findFirstOrThrow({
    where: { organizationId, status: 'CLOSED', openedById: actor('u1').userId },
    orderBy: { closedAt: 'desc' },
  });
  const sale = await db.sale.findFirstOrThrow({ where: { shiftId: shift.id } });

  const reopen = await closeShiftForActor(app, actor('u1'), shift.id, { note: 'x' });
  assert.equal(reopen.status, 409);

  await assert.rejects(
    db.cashShift.update({ where: { id: shift.id }, data: { base: 999 } }),
    /cerrado/i
  );
  await assert.rejects(
    db.sale.update({ where: { id: sale.id }, data: { notes: 'intento' } }),
    /cerrado/i
  );
  await assert.rejects(
    db.salePayment.updateMany({ where: { shiftId: shift.id }, data: { notes: 'intento' } }),
    /cerrado/i
  );
});

test('un administrador no puede abrir turno en una caja de otra tienda', async () => {
  const result = await open('u5', otherRegisterId);
  assert.equal(result.status, 403, result.message);
  assert.match(result.message, /tienda asignada/i);
});

test('el contexto del turno abierto devuelve el último vendedor usado', async () => {
  const opened = await open('u5', registerIds[4]);
  assert.equal(opened.status, 201, opened.message);
  const sale = await sell('u5', cashId, 1000);
  assert.equal(sale.status, 201, sale.message);

  const context = await getMyOpenShiftForActor(app, actor('u5'));
  assert.equal(context.status, 200);
  assert.equal(context.data!.shift.id, opened.data!.id);
  assert.equal(context.data!.lastSellerId, sellerId);
});
