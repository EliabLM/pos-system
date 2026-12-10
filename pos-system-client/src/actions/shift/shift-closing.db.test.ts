import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { Actor } from '@/lib/auth/actor';
import { cancelSaleForActor, createSaleForActor } from '../sale/sale-transaction';
import { addSaleItemForActor } from '../sale-item/sale-item-transaction';
import {
  addSalePaymentForActor,
  deleteSalePaymentForActor,
  updateSalePaymentForActor,
} from '../sale-payment/sale-payment-transaction';
import {
  closeShiftForActor,
  countShiftCloseForActor,
  getMyOpenShiftForActor,
  getShiftReportForActor,
  openShiftForActor,
  recordShiftMovementForActor,
} from './shift-transaction';
import { appDb, ownerDb } from '../../../test/db-clients';

/**
 * #307: el conteo queda fijo y el turno pasa a «En cierre», contra PostgreSQL
 * real (`pnpm test:db`). En ese estado no entra ni sale efectivo: ni ventas, ni
 * abonos, ni retiros o ingresos, ni anulaciones que lo muevan.
 */
const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid');
if (process.env.NODE_ENV !== 'test' || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
  throw new Error('test:db solo corre con NODE_ENV=test contra una base local descartable');
}

const db = ownerDb();
// The code under test connects like the app does: application role + tenant (#26).
const app = appDb(() => organizationId);
const TAG = `CI-307-${Date.now()}`;
const IN_CLOSING = /Este turno está en cierre/;

let organizationId: string;
let storeId: string;
let cashId: string;
let cardId: string;
let productId: string;
let sellerId: string;
const userIds: string[] = [];
let owner: Actor;
let people = 0;

const person = async (role: 'ADMIN' | 'OWNER'): Promise<Actor> => {
  const key = `${++people}`;
  const user = await db.user.create({
    data: { email: `${TAG.toLowerCase()}-${key}@test.co`, name: `${TAG} ${key}`, emailVerified: true },
  });
  userIds.push(user.id);
  await db.membership.create({ data: { userId: user.id, organizationId, role, status: 'ACTIVE' } });
  return { userId: user.id, organizationId, role, storeId: role === 'ADMIN' ? storeId : null };
};

before(async () => {
  organizationId = (await db.organization.create({ data: { name: TAG, email: `${TAG}@pos.test` } })).id;
  storeId = (
    await db.store.create({
      data: { organizationId, name: `${TAG}-tienda`, address: 'Calle 307', saleNumberPrefix: 'T307' },
    })
  ).id;
  cashId = (await db.paymentMethod.create({ data: { organizationId, name: `${TAG}-efectivo`, type: 'CASH' } })).id;
  cardId = (await db.paymentMethod.create({ data: { organizationId, name: `${TAG}-tarjeta`, type: 'CARD' } })).id;
  productId = (
    await db.product.create({
      data: { organizationId, name: `${TAG}-producto`, costPrice: 500, salePrice: 1000, currentStock: 500 },
    })
  ).id;
  sellerId = (await db.seller.create({ data: { organizationId, name: `${TAG}-vendedor` } })).id;
  owner = await person('OWNER');
});

after(async () => {
  await db.auditLog.deleteMany({ where: { actorUserId: { in: userIds } } });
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
  await db.membership.deleteMany({ where: { organizationId } });
  await db.user.deleteMany({ where: { id: { in: userIds } } });
  await db.store.deleteMany({ where: { organizationId } });
  await db.organization.deleteMany({ where: { id: organizationId } });
  await app.$disconnect();
  await db.$disconnect();
});

const open = async (actor: Actor, base = 100_000) => {
  const register = await db.cashRegister.create({
    data: { organizationId, storeId, name: `${TAG}-caja-${++people}` },
  });
  const result = await openShiftForActor(app, actor, { cashRegisterId: register.id, base });
  assert.equal(result.status, 201, result.message);
  return result.data!.id;
};

/** A new administrator with its open shift. */
const cashier = async () => {
  const actor = await person('ADMIN');
  return { actor, shiftId: await open(actor) };
};

const count = async (actor: Actor, shiftId: string, countedCash: number) => {
  const result = await countShiftCloseForActor(app, actor, shiftId, { countedCash });
  assert.equal(result.status, 200, result.message);
  return result.data!;
};

const close = async (actor: Actor, shiftId: string) => {
  const result = await closeShiftForActor(app, actor, shiftId, { note: 'arqueo' });
  assert.equal(result.status, 200, result.message);
  return result.data!;
};

const sell = (actor: Actor, paymentMethodId = cashId, amount = 1000) =>
  createSaleForActor(app, actor, {
    saleData: { storeId, sellerId, status: 'PAID' },
    saleItems: [{ productId, quantity: amount / 1000, unitPrice: 1000 }],
    salePayments: [{ paymentMethodId, amount }],
  });

const sold = async (actor: Actor, paymentMethodId = cashId) => {
  const result = await sell(actor, paymentMethodId);
  assert.equal(result.status, 201, result.message);
  return result.data!.id;
};

const creditSale = async (actor: Actor) => {
  const result = await createSaleForActor(app, actor, {
    saleData: { storeId, sellerId, status: 'PENDING' },
    saleItems: [{ productId, quantity: 10, unitPrice: 1000 }],
  });
  assert.equal(result.status, 201, result.message);
  return result.data!.id;
};

const assertInClosing = (result: { status: number; message: string }) => {
  assert.equal(result.status, 409, result.message);
  assert.match(result.message, IN_CLOSING);
};

test('contar guarda el conteo y deja el turno en cierre; contar otra vez no lo cambia', async () => {
  const { actor, shiftId } = await cashier();

  const preview = await count(actor, shiftId, 99_000);
  assert.equal(Number(preview.expectedCash), 100_000);
  assert.equal(Number(preview.difference), -1000);

  assertInClosing(await countShiftCloseForActor(app, actor, shiftId, { countedCash: 100_000 }));
  const stored = await db.cashShift.findUniqueOrThrow({ where: { id: shiftId } });
  assert.equal(stored.status, 'CLOSING');
  assert.equal(Number(stored.countedCash), 99_000);

  const context = await getMyOpenShiftForActor(app, actor);
  assert.equal(context.data!.shift.status, 'CLOSING');
  const report = await getShiftReportForActor(app, actor, shiftId);
  assert.equal(report.status, 409, 'sin cerrar no hay reporte');
});

test('cerrar no acepta otro monto contado', async () => {
  const { actor, shiftId } = await cashier();
  await count(actor, shiftId, 90_000);

  const withAmount = await closeShiftForActor(app, actor, shiftId, {
    countedCash: 100_000,
    note: 'ajuste',
  } as unknown as { note: string });
  assert.equal(withAmount.status, 400, withAmount.message);

  const report = await close(actor, shiftId);
  assert.equal(Number(report.shift.countedCash), 90_000);
  assert.equal(Number(report.shift.difference), -10_000);
});

test('en un turno en cierre no se vende ni queda nada a medias', async () => {
  const { actor, shiftId } = await cashier();
  await count(actor, shiftId, 100_000);
  const salesBefore = await db.sale.count({ where: { organizationId } });

  assertInClosing(await sell(actor));
  assertInClosing(await sell(actor, cardId));
  assert.equal(await db.sale.count({ where: { organizationId } }), salesBefore);
});

test('a una venta de un turno en cierre no se le agregan artículos', async () => {
  const { actor, shiftId } = await cashier();
  const saleId = await sold(actor);
  await count(actor, shiftId, 101_000);

  assertInClosing(await addSaleItemForActor(app, owner, saleId, { productId, quantity: 1, unitPrice: 1000 }));
});

test('en un turno en cierre no se registran retiros ni ingresos', async () => {
  const { actor, shiftId } = await cashier();
  await count(actor, shiftId, 100_000);

  for (const type of ['WITHDRAWAL', 'DEPOSIT'] as const) {
    assertInClosing(await recordShiftMovementForActor(app, actor, shiftId, { type, amount: 1, reason: 'x' }));
  }
  assert.equal(await db.cashMovement.count({ where: { shiftId } }), 0);
});

test('en un turno en cierre no se abona, ni se corrige o borra un abono suyo', async () => {
  const { actor, shiftId } = await cashier();
  const saleId = await creditSale(actor);
  const abono = await addSalePaymentForActor(app, actor, saleId, { paymentMethodId: cashId, amount: 2000 });
  assert.equal(abono.status, 201, abono.message);
  await count(actor, shiftId, 102_000);

  assertInClosing(await addSalePaymentForActor(app, actor, saleId, { paymentMethodId: cashId, amount: 1000 }));
  assertInClosing(await updateSalePaymentForActor(app, actor, abono.data!.id, { amount: 1 }));
  assertInClosing(await deleteSalePaymentForActor(app, actor, abono.data!.id));
  assertInClosing(await updateSalePaymentForActor(app, owner, abono.data!.id, { amount: 1 }));

  // The sale of a closing shift can still be paid with money that enters elsewhere.
  const other = await cashier();
  const elsewhere = await addSalePaymentForActor(app, other.actor, saleId, { paymentMethodId: cashId, amount: 8000 });
  assert.equal(elsewhere.status, 201, elsewhere.message);
  assert.equal((await db.sale.findUniqueOrThrow({ where: { id: saleId } })).status, 'PAID');
});

test('no se anula una venta que sacaría efectivo de un turno en cierre', async () => {
  const { actor, shiftId } = await cashier();
  const saleId = await sold(actor);
  await count(actor, shiftId, 101_000);
  await open(owner);

  assertInClosing(await cancelSaleForActor(app, actor, saleId, 'x'));
  assertInClosing(await cancelSaleForActor(app, owner, saleId, 'x'));
  assert.equal((await db.sale.findUniqueOrThrow({ where: { id: saleId } })).status, 'PAID');
  await db.cashShift.deleteMany({ where: { openedById: owner.userId, status: 'OPEN' } });
});

test('tampoco si el efectivo en el turno en cierre es un abono de una venta de otro turno', async () => {
  const seller = await cashier();
  const saleId = await creditSale(seller.actor);
  await count(seller.actor, seller.shiftId, 100_000);
  await close(seller.actor, seller.shiftId);

  const collector = await cashier();
  const abono = await addSalePaymentForActor(app, collector.actor, saleId, { paymentMethodId: cashId, amount: 3000 });
  assert.equal(abono.status, 201, abono.message);
  await count(collector.actor, collector.shiftId, 103_000);

  assertInClosing(await cancelSaleForActor(app, owner, saleId, 'x'));
});

test('el propietario sí anula una venta con tarjeta de un turno en cierre: no mueve efectivo', async () => {
  const { actor, shiftId } = await cashier();
  const saleId = await sold(actor, cardId);
  await count(actor, shiftId, 100_000);

  assertInClosing(await cancelSaleForActor(app, actor, saleId, 'x'));
  const result = await cancelSaleForActor(app, owner, saleId, 'cobro repetido');
  assert.equal(result.status, 200, result.message);
});

test('la devolución no entra en el turno en cierre de quien anula', async () => {
  const seller = await cashier();
  const saleId = await sold(seller.actor);
  await count(seller.actor, seller.shiftId, 101_000);
  await close(seller.actor, seller.shiftId);

  const ownerShift = await open(owner);
  await count(owner, ownerShift, 100_000);

  assertInClosing(await cancelSaleForActor(app, owner, saleId, 'x'));
  assert.equal(await db.cashMovement.count({ where: { saleId } }), 0);
  await close(owner, ownerShift);
});

test('la base de datos rechaza ventas, pagos y anulaciones en un turno en cierre', async () => {
  const { actor, shiftId } = await cashier();
  const saleId = await sold(actor);
  const payment = await db.salePayment.findFirstOrThrow({ where: { saleId } });
  await count(actor, shiftId, 101_000);

  const sale = { organizationId, storeId, userId: actor.userId, sellerId, shiftId, subtotal: 1, total: 1 };
  await assert.rejects(db.sale.create({ data: { ...sale, saleNumber: `${TAG}-X`, status: 'PAID' } }), IN_CLOSING);
  await assert.rejects(
    db.salePayment.create({ data: { saleId, shiftId, paymentMethodId: cashId, amount: 1 } }),
    IN_CLOSING
  );
  await assert.rejects(db.salePayment.update({ where: { id: payment.id }, data: { isDeleted: true } }), IN_CLOSING);
  await assert.rejects(
    db.sale.update({ where: { id: saleId }, data: { status: 'CANCELLED', cancelledAt: new Date() } }),
    IN_CLOSING
  );
});

test('una venta a la vez que el conteo queda dentro del esperado o se rechaza', async () => {
  const { actor, shiftId } = await cashier();

  const [first, preview, second] = await Promise.all([
    sell(actor),
    countShiftCloseForActor(app, actor, shiftId, { countedCash: 100_000 }),
    sell(actor),
  ]);
  assert.equal(preview.status, 200, preview.message);

  const saved = [first, second].filter((result) => result.status === 201).length;
  for (const result of [first, second]) {
    if (result.status !== 201) assertInClosing(result);
  }
  assert.equal(Number(preview.data!.expectedCash), 100_000 + saved * 1000);
  assert.equal(await db.salePayment.count({ where: { shiftId } }), saved);
});
