import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { expectedCash } from '@pos/core/shift-cash';
import type { Actor } from '@/lib/auth/actor';
import { createSaleForActor } from '../sale/sale-transaction';
import {
  closeShiftForActor,
  countShiftCloseForActor,
  openShiftForActor,
} from '../shift/shift-transaction';
import {
  addSalePaymentForActor,
  deleteSalePaymentForActor,
  listSalePaymentsForActor,
  updateSalePaymentForActor,
} from './sale-payment-transaction';
import { appDb, ownerDb } from '../../../test/db-clients';

/**
 * CC-POS-41 (#79): abonos en el turno donde entra el dinero, contra PostgreSQL
 * real (`pnpm test:db`).
 */
const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid');
if (process.env.NODE_ENV !== 'test' || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
  throw new Error('test:db solo corre con NODE_ENV=test contra una base local descartable');
}

const db = ownerDb();
// The code under test connects like the app does: application role + tenant (#26).
const app = appDb(() => organizationId);
const TAG = `CI-79-${Date.now()}`;

let organizationId: string;
let otherOrganizationId: string;
let storeId: string;
let otherStoreId: string;
let registerIds: string[];
let otherRegisterId: string;
let cashId: string;
let cardId: string;
let creditId: string;
let productId: string;
let sellerId: string;
let userIds: string[];

const actors = new Map<string, Actor>();
const actor = (key: string): Actor => {
  const found = actors.get(key);
  if (!found) throw new Error(`actor ${key} no existe`);
  return found;
};

before(async () => {
  const org = await db.organization.create({ data: { name: TAG, email: `${TAG}@pos.test` } });
  organizationId = org.id;
  const other = await db.organization.create({
    data: { name: `${TAG}-otra`, email: `${TAG}-otra@pos.test` },
  });
  otherOrganizationId = other.id;

  const store = await db.store.create({
    data: { organizationId, name: `${TAG}-tienda`, address: 'Calle 79', saleNumberPrefix: 'T79' },
  });
  storeId = store.id;
  const otherStore = await db.store.create({
    data: { organizationId, name: `${TAG}-tienda-b`, address: 'Calle 80', saleNumberPrefix: 'T80' },
  });
  otherStoreId = otherStore.id;

  registerIds = [];
  for (let index = 0; index < 6; index++) {
    const register = await db.cashRegister.create({
      data: { organizationId, storeId, name: `${TAG}-caja-${index}` },
    });
    registerIds.push(register.id);
  }
  otherRegisterId = (
    await db.cashRegister.create({
      data: { organizationId, storeId: otherStoreId, name: `${TAG}-caja-b` },
    })
  ).id;

  cashId = (
    await db.paymentMethod.create({ data: { organizationId, name: `${TAG}-efectivo`, type: 'CASH' } })
  ).id;
  cardId = (
    await db.paymentMethod.create({ data: { organizationId, name: `${TAG}-tarjeta`, type: 'CARD' } })
  ).id;
  creditId = (
    await db.paymentMethod.create({ data: { organizationId, name: `${TAG}-credito`, type: 'CREDIT' } })
  ).id;

  productId = (
    await db.product.create({
      data: { organizationId, name: `${TAG}-producto`, costPrice: 500, salePrice: 1000, currentStock: 500 },
    })
  ).id;
  sellerId = (await db.seller.create({ data: { organizationId, name: `${TAG}-vendedor` } })).id;

  userIds = [];
  const roster: [string, 'OWNER' | 'ADMIN', string | null][] = [
    ['admin1', 'ADMIN', storeId],
    ['admin2', 'ADMIN', storeId],
    ['adminB', 'ADMIN', otherStoreId],
    ['owner', 'OWNER', null],
  ];
  for (const [key, role, assignedStore] of roster) {
    const user = await db.user.create({
      data: { email: `${TAG.toLowerCase()}-${key}@test.co`, name: `${TAG} ${key}`, emailVerified: true },
    });
    userIds.push(user.id);
    actors.set(key, { userId: user.id, organizationId, role, storeId: assignedStore });
  }
  actors.set('foreign', {
    userId: userIds[3],
    organizationId: otherOrganizationId,
    role: 'OWNER',
    storeId: null,
  });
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
  await db.organization.deleteMany({ where: { id: { in: [organizationId, otherOrganizationId] } } });
  await app.$disconnect();
  await db.$disconnect();
});

const open = async (key: string, registerId: string, base: number) => {
  const opened = await openShiftForActor(app, actor(key), { cashRegisterId: registerId, base });
  assert.equal(opened.status, 201, opened.message);
  return opened.data!.id;
};

const close = async (key: string, shiftId: string, countedCash: number) => {
  const counted = await countShiftCloseForActor(app, actor(key), shiftId, { countedCash });
  assert.equal(counted.status, 200, counted.message);
  const closed = await closeShiftForActor(app, actor(key), shiftId, { note: 'arqueo' });
  assert.equal(closed.status, 200, closed.message);
};

/** Expected cash of an open shift, without counting it (a count is final). */
const expected = async (shiftId: string) =>
  Number(await expectedCash(db, await db.cashShift.findUniqueOrThrow({ where: { id: shiftId } })));

/** Venta fiada (a crédito) de 10.000, sin pagos. */
const creditSale = async (key: string, saleDate?: Date, targetStoreId = storeId) => {
  const sale = await createSaleForActor(app, actor(key), {
    saleData: { storeId: targetStoreId, sellerId, status: 'PENDING', saleDate, dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) },
    saleItems: [{ productId, quantity: 10, unitPrice: 1000 }],
  });
  assert.equal(sale.status, 201, sale.message);
  return sale.data!.id;
};

const abono = (key: string, saleId: string, amount: number, paymentMethodId = cashId) =>
  addSalePaymentForActor(app, actor(key), saleId, { paymentMethodId, amount });

const lastWeek = () => new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

test('un abono en efectivo hoy a una venta de la semana pasada suma al esperado del turno de hoy', async () => {
  const oldShiftId = await open('admin1', registerIds[0], 50_000);
  const saleId = await creditSale('admin1', lastWeek());
  await close('admin1', oldShiftId, 50_000);

  const todayShiftId = await open('admin1', registerIds[0], 50_000);
  const result = await abono('admin1', saleId, 4_000);
  assert.equal(result.status, 201, result.message);
  assert.equal(result.data!.shiftId, todayShiftId);

  assert.equal(await expected(todayShiftId), 54_000);
  const oldShift = await db.cashShift.findUniqueOrThrow({ where: { id: oldShiftId } });
  assert.equal(Number(oldShift.expectedCash), 50_000, 'el turno de la venta no cambia');

  // Saldar la venta de un turno cerrado actualiza su estado, no el turno.
  const rest = await abono('admin1', saleId, 6_000);
  assert.equal(rest.status, 201, rest.message);
  const sale = await db.sale.findUniqueOrThrow({ where: { id: saleId } });
  assert.equal(sale.status, 'PAID');
  assert.equal(sale.shiftId, oldShiftId);
  assert.ok(sale.paidDate);
  assert.equal(await expected(todayShiftId), 60_000);
  await close('admin1', todayShiftId, 60_000);
});

test('un abono en efectivo sin turno abierto falla y no se guarda', async () => {
  const shiftId = await open('admin2', registerIds[1], 1_000);
  const saleId = await creditSale('admin2');
  await close('admin2', shiftId, 1_000);

  const result = await abono('admin2', saleId, 1_000);
  assert.equal(result.status, 409, result.message);
  assert.match(result.message, /turno abierto/i);
  assert.equal(await db.salePayment.count({ where: { saleId } }), 0);

  const card = await abono('admin2', saleId, 1_000, cardId);
  assert.equal(card.status, 409, card.message);
  assert.equal(await db.salePayment.count({ where: { saleId } }), 0);
});

test('un abono con otro medio queda en el turno abierto pero no suma al efectivo esperado', async () => {
  const shiftId = await open('admin1', registerIds[2], 2_000);
  const saleId = await creditSale('admin1');

  const result = await abono('admin1', saleId, 3_000, cardId);
  assert.equal(result.status, 201, result.message);
  assert.equal(result.data!.shiftId, shiftId);
  assert.equal(await expected(shiftId), 2_000);
  await close('admin1', shiftId, 2_000);
});

test('una venta a crédito no cambia el efectivo esperado y el crédito no sirve como abono', async () => {
  const shiftId = await open('admin1', registerIds[3], 8_000);
  const pending = await creditSale('admin1');
  assert.equal(await expected(shiftId), 8_000);

  // #325: the «Crédito» method is rejected; credit is the status of the sale.
  const creditMethodSale = await createSaleForActor(app, actor('admin1'), {
    saleData: { storeId, sellerId, status: 'PENDING', dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) },
    saleItems: [{ productId, quantity: 2, unitPrice: 1000 }],
    salePayments: [{ paymentMethodId: creditId, amount: 2_000 }],
  });
  assert.equal(creditMethodSale.status, 400, creditMethodSale.message);
  assert.match(creditMethodSale.message, /Crédito ya no se usa/);
  assert.equal(await expected(shiftId), 8_000);

  const asAbono = await abono('admin1', pending, 1_000, creditId);
  assert.equal(asAbono.status, 400, asAbono.message);
  const over = await abono('admin1', pending, 10_000.01);
  assert.equal(over.status, 400, over.message);
  assert.match(over.message, /saldo por cobrar/i);
  assert.equal(await expected(shiftId), 8_000);
  await close('admin1', shiftId, 8_000);
});

test('un pago antiguo con método Crédito no cuenta como cobrado: ni en el saldo ni para saldar la venta', async () => {
  const shiftId = await open('admin1', registerIds[2], 0);
  const saleId = await creditSale('admin1');
  // Legacy row: createSaleForActor no longer stores Crédito payments.
  const legacy = await db.salePayment.create({
    data: { saleId, shiftId, paymentMethodId: creditId, amount: 10_000, paymentDate: new Date() },
  });
  const edit = await updateSalePaymentForActor(app, actor('admin1'), legacy.id, { amount: 1_000 });
  assert.equal(edit.status, 400, edit.message);
  assert.match(edit.message, /Crédito ya no se usa/);

  const over = await abono('admin1', saleId, 10_000);
  assert.equal(over.status, 201, over.message);
  assert.equal((await db.sale.findUniqueOrThrow({ where: { id: saleId } })).status, 'PAID');

  const remove = await deleteSalePaymentForActor(app, actor('admin1'), over.data!.id);
  assert.equal(remove.status, 200, remove.message);
  assert.equal((await db.sale.findUniqueOrThrow({ where: { id: saleId } })).status, 'PENDING');
  await close('admin1', shiftId, 0);
});

test('modificar o borrar un pago de un turno cerrado falla con un mensaje claro', async () => {
  const shiftId = await open('admin1', registerIds[4], 0);
  const saleId = await creditSale('admin1');
  const payment = await abono('admin1', saleId, 5_000);
  assert.equal(payment.status, 201, payment.message);
  const paymentId = payment.data!.id;

  const edited = await updateSalePaymentForActor(app, actor('admin1'), paymentId, { amount: 4_000 });
  assert.equal(edited.status, 200, edited.message);
  assert.equal(await expected(shiftId), 4_000);

  await close('admin1', shiftId, 4_000);

  const update = await updateSalePaymentForActor(app, actor('admin1'), paymentId, { amount: 1_000 });
  assert.equal(update.status, 409, update.message);
  assert.match(update.message, /turno cerrado/i);
  const remove = await deleteSalePaymentForActor(app, actor('admin1'), paymentId);
  assert.equal(remove.status, 409, remove.message);
  assert.match(remove.message, /turno cerrado/i);

  const stored = await db.salePayment.findUniqueOrThrow({ where: { id: paymentId } });
  assert.equal(Number(stored.amount), 4_000);
  assert.equal(stored.isDeleted, false);
});

test('borrar un abono del turno abierto reabre la deuda de una venta ya saldada', async () => {
  const shiftId = await open('admin1', registerIds[5], 0);
  const saleId = await creditSale('admin1');
  const payment = await abono('admin1', saleId, 10_000);
  assert.equal(payment.status, 201, payment.message);
  assert.equal((await db.sale.findUniqueOrThrow({ where: { id: saleId } })).status, 'PAID');

  const remove = await deleteSalePaymentForActor(app, actor('admin1'), payment.data!.id);
  assert.equal(remove.status, 200, remove.message);
  assert.equal((await db.sale.findUniqueOrThrow({ where: { id: saleId } })).status, 'PENDING');
  assert.equal(await expected(shiftId), 0);
  await close('admin1', shiftId, 0);
});

test('el administrador solo abona ventas de su tienda; el propietario, de cualquiera de la organización', async () => {
  await open('adminB', otherRegisterId, 0);
  const saleInStoreB = await creditSale('adminB', undefined, otherStoreId);

  const ownerShiftRegister = await db.cashRegister.create({
    data: { organizationId, storeId, name: `${TAG}-caja-owner` },
  });
  const ownerShiftId = await open('owner', ownerShiftRegister.id, 0);
  const adminShiftId = await open('admin1', registerIds[0], 0);

  const denied = await abono('admin1', saleInStoreB, 1_000);
  assert.equal(denied.status, 403, denied.message);
  assert.equal(await db.salePayment.count({ where: { saleId: saleInStoreB } }), 0);
  const adminBPayment = await abono('adminB', saleInStoreB, 1_000);
  assert.equal(adminBPayment.status, 201, adminBPayment.message);
  const edit = await updateSalePaymentForActor(app, actor('admin1'), adminBPayment.data!.id, { amount: 500 });
  assert.equal(edit.status, 403, edit.message);
  const remove = await deleteSalePaymentForActor(app, actor('admin1'), adminBPayment.data!.id);
  assert.equal(remove.status, 403, remove.message);

  const byOwner = await abono('owner', saleInStoreB, 1_000);
  assert.equal(byOwner.status, 201, byOwner.message);
  assert.equal(byOwner.data!.shiftId, ownerShiftId);

  const foreign = await abono('foreign', saleInStoreB, 1_000);
  assert.equal(foreign.status, 404, foreign.message);

  await close('admin1', adminShiftId, 0);
});

test('el administrador solo edita o borra pagos de su propio turno abierto; el propietario, de cualquier turno abierto', async () => {
  const shift1 = await open('admin1', registerIds[0], 0);
  const shift2 = await open('admin2', registerIds[1], 0);
  const saleId = await creditSale('admin1');

  const payment = await abono('admin2', saleId, 5_000);
  assert.equal(payment.status, 201, payment.message);
  assert.equal(payment.data!.shiftId, shift2);
  const paymentId = payment.data!.id;

  const edit = await updateSalePaymentForActor(app, actor('admin1'), paymentId, { amount: 1_000 });
  assert.equal(edit.status, 403, edit.message);
  const remove = await deleteSalePaymentForActor(app, actor('admin1'), paymentId);
  assert.equal(remove.status, 403, remove.message);
  assert.equal(await expected(shift2), 5_000, 'el arqueo del otro turno no cambia');

  const own = await updateSalePaymentForActor(app, actor('admin2'), paymentId, { amount: 4_000 });
  assert.equal(own.status, 200, own.message);
  const byOwner = await updateSalePaymentForActor(app, actor('owner'), paymentId, { amount: 3_000 });
  assert.equal(byOwner.status, 200, byOwner.message);
  assert.equal(await expected(shift2), 3_000);
  const ownerDelete = await deleteSalePaymentForActor(app, actor('owner'), paymentId);
  assert.equal(ownerDelete.status, 200, ownerDelete.message);

  await close('admin1', shift1, 0);
  await close('admin2', shift2, 0);
});

test('el administrador solo lee los abonos de las ventas de su tienda', async () => {
  const shiftId = await open('admin1', registerIds[0], 0);
  const saleId = await creditSale('admin1');
  const payment = await abono('admin1', saleId, 1_000);
  assert.equal(payment.status, 201, payment.message);

  const own = await listSalePaymentsForActor(app, actor('admin1'), saleId);
  assert.equal(own.status, 200, own.message);
  assert.equal(own.data!.length, 1);
  const owner = await listSalePaymentsForActor(app, actor('owner'), saleId);
  assert.equal(owner.data!.length, 1);

  const otherStoreAdmin = await listSalePaymentsForActor(app, actor('adminB'), saleId);
  assert.equal(otherStoreAdmin.status, 403, otherStoreAdmin.message);
  assert.equal(otherStoreAdmin.data, null);
  const foreign = await listSalePaymentsForActor(app, actor('foreign'), saleId);
  assert.deepEqual(foreign.data, []);

  await close('admin1', shiftId, 1_000);
});

test('la excepción del trigger de ventas solo deja cambiar el estado de cobro de una venta de un turno cerrado', async () => {
  const closedShiftId = await open('admin1', registerIds[0], 0);
  const saleId = await creditSale('admin1');
  await close('admin1', closedShiftId, 0);
  const openShiftId = await open('admin2', registerIds[1], 0);
  const otherSeller = await db.seller.create({ data: { organizationId, name: `${TAG}-vendedor-2` } });

  const before = await db.sale.findUniqueOrThrow({ where: { id: saleId } });
  const forbiddenChanges: [string, Record<string, unknown>][] = [
    ['anularla', { status: 'CANCELLED' }],
    ['cambiar el total', { total: 1 }],
    ['cambiar el vendedor', { sellerId: otherSeller.id }],
    ['marcarla como borrada', { isDeleted: true, deletedAt: new Date() }],
    ['moverla a otro turno abierto', { shiftId: openShiftId }],
    ['cambiar el estado y el total a la vez', { status: 'PAID', total: 1 }],
  ];
  for (const [name, data] of forbiddenChanges) {
    await assert.rejects(() => db.sale.update({ where: { id: saleId }, data }), /turno/, name);
  }

  const after = await db.sale.findUniqueOrThrow({ where: { id: saleId } });
  assert.equal(after.status, before.status);
  assert.equal(after.total.toString(), before.total.toString());
  assert.equal(after.sellerId, before.sellerId);
  assert.equal(after.isDeleted, false);
  assert.equal(after.shiftId, closedShiftId);

  // Lo único permitido: el estado de cobro (PAID/PENDING/OVERDUE) y su fecha.
  const settled = await db.sale.update({
    where: { id: saleId },
    data: { status: 'PAID', paidDate: new Date() },
  });
  assert.equal(settled.status, 'PAID');

  await close('admin2', openShiftId, 0);
});
