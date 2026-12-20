import { request } from '../../../test/request-headers';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import bcrypt from 'bcrypt';
import { auth } from '@/lib/auth/better-auth';
import { addSalePayment } from '../sale-payment/sale-payment.actions';
import { cancelSale, createSale, updateSale } from './sale.actions';
import { ownerDb } from '../../../test/db-clients';

const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid');
if (process.env.NODE_ENV !== 'test' || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
  throw new Error('test:db solo corre con NODE_ENV=test contra una base local descartable');
}

const db = ownerDb();
const BASE_URL = process.env.BETTER_AUTH_URL ?? 'http://localhost:3000';
const TAG = `ci-161-${Date.now()}`;
const PASSWORD = 'EstadoVenta#2026';

let organizationId: string;
let storeId: string;
let sellerId: string;
let cashId: string;
let userId: string;

before(async () => {
  const org = await db.organization.create({ data: { name: TAG, email: `${TAG}@pos.test` } });
  organizationId = org.id;
  storeId = (await db.store.create({ data: { organizationId, name: TAG, address: 'Prueba CI' } })).id;
  const email = `${TAG}-owner@pos.test`;
  const user = await db.user.create({
    data: { email, name: TAG, emailVerified: true },
  });
  await db.account.create({
    data: { userId: user.id, providerId: 'credential', accountId: user.id, password: await bcrypt.hash(PASSWORD, 4) },
  });
  userId = user.id;
  await db.membership.create({ data: { userId, organizationId, role: 'OWNER' } });
  const res = await auth.handler(
    new Request(`${BASE_URL}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: { origin: BASE_URL, 'content-type': 'application/json', 'x-forwarded-for': '10.161.0.1' },
      body: JSON.stringify({ email, password: PASSWORD }),
    }),
  );
  assert.equal(res.status, 200, await res.text());
  request.headers = new Headers({ cookie: res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ') });

  sellerId = (await db.seller.create({ data: { organizationId, name: TAG } })).id;
  cashId = (await db.paymentMethod.create({ data: { organizationId, name: TAG, type: 'CASH' } })).id;
  const register = await db.cashRegister.create({ data: { organizationId, storeId, name: TAG } });
  await db.cashShift.create({ data: { organizationId, cashRegisterId: register.id, openedById: userId, base: 0 } });
});

after(async () => {
  const inOrg = { organizationId };
  await db.auditLog.deleteMany({ where: inOrg });
  await db.stockMovement.deleteMany({ where: inOrg });
  await db.salePayment.deleteMany({ where: { sale: inOrg } });
  await db.saleItem.deleteMany({ where: { sale: inOrg } });
  await db.sale.deleteMany({ where: inOrg });
  await db.cashShift.deleteMany({ where: inOrg });
  await db.cashRegister.deleteMany({ where: inOrg });
  await db.paymentMethod.deleteMany({ where: inOrg });
  await db.product.deleteMany({ where: inOrg });
  await db.seller.deleteMany({ where: inOrg });
  await db.customer.deleteMany({ where: inOrg });
  await db.membership.deleteMany({ where: inOrg });
  await db.user.deleteMany({ where: { id: userId } });
  await db.store.deleteMany({ where: inOrg });
  await db.organization.delete({ where: { id: organizationId } });
  await db.$disconnect();
});

async function sell(status: 'PAID' | 'PENDING', customerId?: string) {
  const product = await db.product.create({
    data: { organizationId, name: `${TAG}-${crypto.randomUUID()}`, costPrice: 600, salePrice: 1000, currentStock: 20 },
  });
  const result = await createSale({
    saleData: { storeId, sellerId, customerId, status, ...(status === 'PENDING' ? { dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) } : {}) },
    saleItems: [{ productId: product.id, quantity: 2 }],
    salePayments: status === 'PAID' ? [{ paymentMethodId: cashId, amount: 2000 }] : [],
  });
  assert.equal(result.status, 201, result.message);
  return { id: result.data!.id, productId: product.id };
}

const pay = async (saleId: string, amount: number) =>
  assert.equal((await addSalePayment(saleId, { paymentMethodId: cashId, amount })).status, 201);

const saleRow = (id: string) => db.sale.findUniqueOrThrow({ where: { id } });
const stockOf = async (id: string) => (await db.product.findUniqueOrThrow({ where: { id } })).currentStock;

test('updateSale no anula: responde 400 y no toca la venta, el stock ni la auditoría', async () => {
  const sale = await sell('PENDING');
  const logged = await db.auditLog.count({ where: { targetId: sale.id } });
  const result = await updateSale(sale.id, { status: 'CANCELLED' });
  assert.equal(result.status, 400, result.message);
  assert.match(result.message, /anular/);
  assert.equal((await saleRow(sale.id)).status, 'PENDING');
  assert.equal(await stockOf(sale.productId), 18);
  assert.equal(await db.auditLog.count({ where: { targetId: sale.id } }), logged);
});

const logOf = (targetId: string, event: string) =>
  db.auditLog.findMany({ where: { targetId, metadata: { path: ['event'], equals: event } } });

test('la venta y el abono de la web dejan su registro igual que la app, con canal web', async () => {
  const sale = await sell('PENDING');
  await pay(sale.id, 500);

  const [created] = await logOf(sale.id, 'sale.created');
  assert.equal(created?.actorUserId, userId);
  assert.equal(created?.storeId, storeId);
  assert.equal(created?.theme, 'SALES');
  assert.notEqual(created?.sequence, null);
  assert.deepEqual(created?.metadata, { event: 'sale.created', channel: 'WEB' });
  assert.deepEqual(
    { ...(created?.newValues as Record<string, unknown>), saleDate: null, dueDate: null, cashRegisterId: null, shiftId: null },
    {
      saleNumber: (await saleRow(sale.id)).saleNumber,
      status: 'PENDING',
      userId,
      storeId,
      cashRegisterId: null,
      shiftId: null,
      sellerId,
      customerId: null,
      saleDate: null,
      dueDate: null,
      notes: null,
      total: 2000,
      items: [{ productId: sale.productId, unitMeasureId: null, quantity: 2, unitPrice: 1000, unitCost: 600, subtotal: 2000 }],
      payments: [],
    },
  );

  const payments = await db.auditLog.findMany({
    where: { organizationId, metadata: { path: ['event'], equals: 'sale_payment.created' } },
  });
  const abono = payments.find((row) => (row.newValues as { saleId?: string }).saleId === sale.id);
  assert.equal(abono?.theme, 'SALES');
  assert.deepEqual(abono?.metadata, { event: 'sale_payment.created', channel: 'WEB' });
  assert.equal((abono?.newValues as { amount?: number }).amount, 500);
});

test('editar una venta deja sale.updated con solo lo que cambió; guardarla igual no deja registro', async () => {
  const sale = await sell('PENDING');

  assert.equal((await updateSale(sale.id, { notes: 'Entregar el lunes' })).status, 200);
  assert.equal((await updateSale(sale.id, { notes: 'Entregar el lunes' })).status, 200);

  const rows = await logOf(sale.id, 'sale.updated');
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.theme, 'SALES');
  assert.deepEqual(rows[0]?.oldValues, { notes: null });
  assert.deepEqual(rows[0]?.newValues, { notes: 'Entregar el lunes' });
});

test('una venta anulada no vuelve a otro estado', async () => {
  const sale = await sell('PENDING');
  assert.equal((await cancelSale(sale.id)).status, 200);
  for (const status of ['PENDING', 'PAID', 'OVERDUE'] as const) {
    assert.equal((await updateSale(sale.id, { status })).status, 400, status);
  }
  assert.equal((await saleRow(sale.id)).status, 'CANCELLED');
  assert.equal(await stockOf(sale.productId), 20);
});

test('no se marca pagada una venta con saldo pendiente', async () => {
  const sale = await sell('PENDING');
  await pay(sale.id, 500);
  const result = await updateSale(sale.id, { status: 'PAID' });
  assert.equal(result.status, 400, result.message);
  assert.match(result.message, /abono/);
  const row = await saleRow(sale.id);
  assert.equal(row.status, 'PENDING');
  assert.equal(row.paidDate, null);
});

test('no se marca pendiente ni vencida una venta ya cobrada completa', async () => {
  const sale = await sell('PENDING');
  await pay(sale.id, 2000);
  for (const status of ['PENDING', 'OVERDUE'] as const) {
    assert.equal((await updateSale(sale.id, { status })).status, 400, status);
  }
  assert.equal((await saleRow(sale.id)).status, 'PAID');
});

test('una venta rápida sin abonos puede pasar a pendiente y pierde la fecha de pago', async () => {
  const sale = await sell('PAID');
  await db.salePayment.deleteMany({ where: { saleId: sale.id } });
  const result = await updateSale(sale.id, { status: 'PENDING' });
  assert.equal(result.status, 200, result.message);
  assert.equal((await saleRow(sale.id)).paidDate, null);
});

test('las notas se editan sin cambiar el estado, y paidDate no se fija con saldo pendiente', async () => {
  const sale = await sell('PENDING');
  const result = await updateSale(sale.id, { notes: 'Entregar el lunes', status: 'PENDING', paidDate: new Date() });
  assert.equal(result.status, 200, result.message);
  const row = await saleRow(sale.id);
  assert.equal(row.notes, 'Entregar el lunes');
  assert.equal(row.paidDate, null);
});

test('no se quita la fecha de vencimiento a una venta con saldo', async () => {
  const sale = await sell('PENDING');
  await pay(sale.id, 500);
  const before = (await saleRow(sale.id)).dueDate;
  const result = await updateSale(sale.id, { dueDate: null, notes: 'sin fecha' });
  assert.equal(result.status, 400, result.message);
  assert.match(result.message, /fecha de vencimiento/);
  const row = await saleRow(sale.id);
  assert.deepEqual(row.dueDate, before);
  assert.equal(row.notes, null);
});

test('la fecha de una venta con saldo se cambia, y la de una pagada se puede quitar', async () => {
  const sale = await sell('PENDING');
  const next = new Date('2999-01-15T05:00:00Z');
  const moved = await updateSale(sale.id, { dueDate: next });
  assert.equal(moved.status, 200, moved.message);
  assert.deepEqual((await saleRow(sale.id)).dueDate, next);
  await pay(sale.id, 2000);
  const removed = await updateSale(sale.id, { dueDate: null });
  assert.equal(removed.status, 200, removed.message);
  assert.equal((await saleRow(sale.id)).dueDate, null);
});

const newCustomer = async (isActive: boolean) =>
  (await db.customer.create({ data: { organizationId, firstName: TAG, lastName: 'Cliente', isActive } })).id;

test('una venta no cambia a un cliente desactivado', async () => {
  const current = await newCustomer(true);
  const sale = await sell('PENDING', current);

  const result = await updateSale(sale.id, { customerId: await newCustomer(false), notes: 'otro cliente' });

  assert.equal(result.status, 400, result.message);
  assert.equal(result.message, 'El cliente está desactivado: no se le puede vender');
  const row = await saleRow(sale.id);
  assert.equal(row.customerId, current);
  assert.equal(row.notes, null);
});

test('una venta cambia a un cliente activo, y no a uno que no existe', async () => {
  const sale = await sell('PENDING', await newCustomer(true));
  const next = await newCustomer(true);

  const missing = await updateSale(sale.id, { customerId: crypto.randomUUID() });
  assert.equal(missing.status, 400);
  assert.equal(missing.message, 'El cliente especificado no existe');

  assert.equal((await updateSale(sale.id, { customerId: next })).status, 200);
  assert.equal((await saleRow(sale.id)).customerId, next);
});

test('una venta de un cliente que se desactivó se edita sin quitarlo y recibe abonos', async () => {
  const customerId = await newCustomer(true);
  const sale = await sell('PENDING', customerId);
  await db.customer.update({ where: { id: customerId }, data: { isActive: false } });

  const result = await updateSale(sale.id, { customerId, notes: 'Entregar el lunes' });

  assert.equal(result.status, 200, result.message);
  assert.equal((await saleRow(sale.id)).notes, 'Entregar el lunes');
  await pay(sale.id, 500);
});
