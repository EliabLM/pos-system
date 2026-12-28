import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import type { Prisma } from '@pos/core/prisma/client';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import type { HttpMethod } from '../contract/route.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Member, type Tenant } from '../test/fixtures.js';

const RECEIVABLE = '/api/v1/accounts-receivable';
const ACCOUNT = `${RECEIVABLE}/customers/{id}`;
const PREVIEW = `${RECEIVABLE}/customers/{id}/payment-allocation`;
const SPLIT = `${RECEIVABLE}/customers/{id}/payments`;
const OPENING_BALANCE = `${RECEIVABLE}/opening-balances/{id}`;
const PAYMENTS = `${RECEIVABLE}/opening-balances/{id}/payments`;
const PAYMENT = `${RECEIVABLE}/opening-balances/{id}/payments/{paymentId}`;
const SHIFTS = '/api/v1/shifts';
const COUNT = '/api/v1/shifts/{id}/count';
const CLOSE = '/api/v1/shifts/{id}/close';
const FORCE = '/api/v1/shifts/{id}/force-close';
const REPORT = '/api/v1/shifts/{id}/report';
const CASH_FLOW = '/api/v1/reports/financial/cash-flow';
const PROFIT_LOSS = '/api/v1/reports/financial/profit-loss';
const SALES_DETAILED = '/api/v1/reports/sales/detailed';
const BY_METHOD = '/api/v1/reports/sales/by-payment-method';
const BY_SELLER = '/api/v1/reports/sales/by-seller';
const CASH_STATUS = '/api/v1/dashboard/cash-status';
const NOW = new Date('2026-12-28T10:00:00-05:00');
const TODAY = { from: '2026-12-28', to: '2026-12-28' };

interface Counter {
  member: Member;
  cajaId: string;
  shiftId: string;
}

describe('cuentas por cobrar: abonos de un saldo inicial (#901)', { timeout: 60_000 }, () => {
  const app = createApp({ webUrl: 'https://pos.example.test' });
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let beta: Tenant;
  let norteId: string;
  let cashId: string;
  let transferId: string;
  let betaCashId: string;
  let contract: OpenApiDocument;
  const cookies = new Map<string, string>();

  const as = async (member: Member) => {
    const cached = cookies.get(member.email);
    if (cached) return cached;
    const cookie = await signIn(app, member.email);
    cookies.set(member.email, cookie);
    return cookie;
  };

  const send = async (
    method: HttpMethod,
    path: string,
    member: Member,
    {
      id = '',
      paymentId = '',
      body,
      key = null,
      query,
    }: { id?: string; paymentId?: string; body?: object; key?: string | null; query?: object } = {},
  ) => {
    let pending = request(app)[method](path.replace('{id}', id).replace('{paymentId}', paymentId)).set('cookie', await as(member));
    if (key) pending = pending.set('idempotency-key', key);
    if (query) pending = pending.query(query);
    const res = await (body ? pending.send(body) : pending);
    assertMatchesContract(contract, res, method, path);
    return res;
  };

  const newAdmin = async (storeId: string, label: string) => {
    const member = await fixtures.createUser(label);
    await db.membership.create({ data: { userId: member.id, organizationId: alpha.organization.id, role: 'ADMIN', defaultStoreId: storeId } });
    return member;
  };

  const openShift = async (member: Member, storeId: string, label: string, tenant = alpha): Promise<Counter> => {
    const caja = await db.cashRegister.create({ data: { organizationId: tenant.organization.id, storeId, name: `Caja ${label}` } });
    const res = await send('post', SHIFTS, member, { key: randomUUID(), body: { cashRegisterId: caja.id, base: 100_000 } });
    if (res.status !== 201) throw new Error(`open ${res.status}: ${res.text}`);
    return { member, cajaId: caja.id, shiftId: res.body.id as string };
  };

  const customer = async (firstName: string, tenant = alpha) =>
    (
      await db.customer.create({
        data: { organizationId: tenant.organization.id, firstName, lastName: `Ruiz ${randomUUID().slice(0, 6)}` },
      })
    ).id;

  const openingBalance = async (customerId: string, { amount = 150_000, dueDate = '2027-01-15', storeId = alpha.store.id } = {}) => {
    const res = await send('post', `${RECEIVABLE}/opening-balances`, alpha.owner, {
      key: randomUUID(),
      body: { customerId, storeId, amount, dueDate },
    });
    if (res.status !== 201) throw new Error(`opening ${res.status}: ${res.text}`);
    return res.body.id as string;
  };

  const abonar = (member: Member, id: string, body: object, key: string | null = randomUUID()) =>
    send('post', PAYMENTS, member, { id, key, body });

  const detail = async (id: string, member: Member = alpha.owner) => {
    const res = await send('get', OPENING_BALANCE, member, { id });
    expect(res.status).toBe(200);
    return res.body;
  };

  const holdBalance = (id: string, moveTo: string) => {
    let release: () => void = () => undefined;
    let markReady: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const ready = new Promise<void>((resolve) => {
      markReady = resolve;
    });
    const done = db.$transaction(
      async (tx: Prisma.TransactionClient) => {
        await tx.$queryRaw`SELECT id FROM customer_opening_balances WHERE id = ${id}::uuid FOR UPDATE`;
        markReady();
        await gate;
        await tx.$executeRaw`UPDATE customer_opening_balances SET store_id = ${moveTo}::uuid WHERE id = ${id}::uuid`;
      },
      { timeout: 30_000 },
    );
    return { ready, release: () => release(), done };
  };

  const sumOf = (rows: { amount: number }[]) => rows.reduce((sum, row) => sum + row.amount, 0);
  const collectedOf = (rows: Record<'totalAmount' | 'transactionCount', number>[], field: 'totalAmount' | 'transactionCount') =>
    rows.reduce((sum, row) => sum + row[field], 0);

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa-abono-si');
    beta = await fixtures.createTenant('beta-abono-si');
    await db.store.update({ where: { id: alpha.store.id }, data: { name: 'Centro' } });
    norteId = (await db.store.create({ data: { organizationId: alpha.organization.id, name: 'Norte', address: 'Calle 2' } })).id;
    const organizationId = alpha.organization.id;
    cashId = (await db.paymentMethod.create({ data: { organizationId, name: 'Efectivo', type: 'CASH' } })).id;
    transferId = (await db.paymentMethod.create({ data: { organizationId, name: 'Nequi', type: 'TRANSFER' } })).id;
    betaCashId = (await db.paymentMethod.create({ data: { organizationId: beta.organization.id, name: 'Efectivo', type: 'CASH' } })).id;
  });

  afterAll(async () => {
    vi.useRealTimers();
    await fixtures.cleanUp();
  });

  describe('el arqueo del turno', () => {
    it('abrir turno, abonar $50.000 en efectivo a un saldo inicial, contar y cerrar sin descuadre', async () => {
      const cashier = await newAdmin(alpha.store.id, 'arqueo-si');
      const { shiftId } = await openShift(cashier, alpha.store.id, 'arqueo');
      const carmen = await customer('Carmen');
      const id = await openingBalance(carmen);

      const paid = await abonar(cashier, id, { paymentMethodId: cashId, amount: 50_000 });
      const counted = await send('post', COUNT, cashier, { id: shiftId, key: randomUUID(), body: { countedCash: 150_000 } });
      const closed = await send('post', CLOSE, cashier, { id: shiftId, key: randomUUID(), body: {} });
      const report = await send('get', REPORT, cashier, { id: shiftId });

      expect(paid.status).toBe(201);
      expect(paid.body).toMatchObject({ id, amount: 150_000, paid: 50_000, balance: 100_000 });
      expect(paid.body.payments).toEqual([
        expect.objectContaining({ amount: 50_000, paymentMethod: expect.objectContaining({ id: cashId, type: 'CASH' }), lockReason: null }),
      ]);
      expect(counted.status).toBe(200);
      expect(counted.body.count).toEqual({ countedCash: 150_000, expectedCash: 150_000, difference: 0 });
      expect(closed.status).toBe(200);
      expect(report.status).toBe(200);
      expect(report.body.paymentTotals).toEqual([expect.objectContaining({ paymentMethodId: cashId, name: 'Efectivo', total: 50_000 })]);
      expect(report.body.salesCount).toBe(0);
    });

    it('un abono por transferencia sale en el reporte de cierre pero no cambia el efectivo esperado', async () => {
      const cashier = await newAdmin(alpha.store.id, 'transfer-si');
      const { shiftId } = await openShift(cashier, alpha.store.id, 'transfer');
      const id = await openingBalance(await customer('Luis'));

      expect((await abonar(cashier, id, { paymentMethodId: transferId, amount: 30_000 })).status).toBe(201);
      const counted = await send('post', COUNT, cashier, { id: shiftId, key: randomUUID(), body: { countedCash: 100_000 } });
      await send('post', CLOSE, cashier, { id: shiftId, key: randomUUID(), body: {} });
      const report = await send('get', REPORT, cashier, { id: shiftId });

      expect(counted.body.count).toEqual({ countedCash: 100_000, expectedCash: 100_000, difference: 0 });
      expect(report.body.paymentTotals).toEqual([expect.objectContaining({ paymentMethodId: transferId, total: 30_000 })]);
    });

    it('el cierre forzado cuenta el efectivo de un abono a un saldo inicial', async () => {
      const cashier = await newAdmin(alpha.store.id, 'forzado-si');
      const { shiftId } = await openShift(cashier, alpha.store.id, 'forzado');
      const id = await openingBalance(await customer('Rosa'));
      await abonar(cashier, id, { paymentMethodId: cashId, amount: 20_000 });

      const forced = await send('post', FORCE, alpha.owner, { id: shiftId, key: randomUUID(), body: { countedCash: 120_000 } });

      expect(forced.status).toBe(200);
      expect(forced.body.count).toEqual({ countedCash: 120_000, expectedCash: 120_000, difference: 0 });
    });

    it('el efectivo de ese abono alcanza para un retiro', async () => {
      const cashier = await newAdmin(alpha.store.id, 'retiro-si');
      const { shiftId } = await openShift(cashier, alpha.store.id, 'retiro');
      const id = await openingBalance(await customer('Inés'));
      await abonar(cashier, id, { paymentMethodId: cashId, amount: 40_000 });

      const res = await send('post', `${SHIFTS}/{id}/movements`, cashier, {
        id: shiftId,
        key: randomUUID(),
        body: { type: 'WITHDRAWAL', amount: 140_000, reason: 'Caja fuerte' },
      });

      expect(res.status).toBe(201);
    });
  });

  describe('los reportes', () => {
    it('suma en Entradas y salidas de dinero y en lo cobrado por medio de pago, y no en ventas, vendedores ni Pérdidas y ganancias', async () => {
      const cashier = await newAdmin(norteId, 'reportes-si');
      await openShift(cashier, norteId, 'reportes');
      const id = await openingBalance(await customer('Julia'), { storeId: norteId });
      const query = { ...TODAY, storeId: norteId };
      const before = {
        flow: (await send('get', CASH_FLOW, alpha.owner, { query })).body,
        pl: (await send('get', PROFIT_LOSS, alpha.owner, { query })).body,
        sales: (await send('get', SALES_DETAILED, alpha.owner, { query })).body,
        methods: (await send('get', BY_METHOD, alpha.owner, { query })).body,
        centroMethods: (await send('get', BY_METHOD, alpha.owner, { query: { ...TODAY, storeId: alpha.store.id } })).body,
        cashStatus: (await send('get', CASH_STATUS, alpha.owner, { query: { storeId: norteId, date: TODAY.from } })).body,
        sellers: (await send('get', BY_SELLER, alpha.owner, { query })).body,
      };

      await abonar(cashier, id, { paymentMethodId: cashId, amount: 25_000 });
      await abonar(cashier, id, { paymentMethodId: transferId, amount: 15_000 });
      const flow = (await send('get', CASH_FLOW, alpha.owner, { query })).body;
      const centro = (await send('get', CASH_FLOW, alpha.owner, { query: { ...TODAY, storeId: alpha.store.id } })).body;

      expect(flow.summary.cashInflows - before.flow.summary.cashInflows).toBe(40_000);
      expect(sumOf(flow.summary.cashByMethod) - sumOf(before.flow.summary.cashByMethod)).toBe(40_000);
      expect(flow.summary.cashByMethod).toEqual(expect.arrayContaining([expect.objectContaining({ method: 'Nequi' })]));
      expect(centro.summary.cashByMethod).not.toEqual(expect.arrayContaining([expect.objectContaining({ method: 'Nequi', amount: 15_000 })]));
      expect((await send('get', PROFIT_LOSS, alpha.owner, { query })).body).toEqual(before.pl);
      expect((await send('get', SALES_DETAILED, alpha.owner, { query })).body).toEqual(before.sales);
      const methods = (await send('get', BY_METHOD, alpha.owner, { query })).body;
      const cashStatus = (await send('get', CASH_STATUS, alpha.owner, { query: { storeId: norteId, date: TODAY.from } })).body;
      expect(collectedOf(methods.data, 'totalAmount') - collectedOf(before.methods.data, 'totalAmount')).toBe(40_000);
      expect(collectedOf(methods.data, 'transactionCount') - collectedOf(before.methods.data, 'transactionCount')).toBe(2);
      expect(collectedOf(cashStatus.data, 'totalAmount') - collectedOf(before.cashStatus.data, 'totalAmount')).toBe(40_000);
      expect((await send('get', BY_METHOD, alpha.owner, { query: { ...TODAY, storeId: alpha.store.id } })).body).toEqual(before.centroMethods);
      expect((await send('get', BY_SELLER, alpha.owner, { query })).body).toEqual(before.sellers);
    });
  });

  describe('el saldo', () => {
    it('nunca supera el saldo, tampoco con dos abonos a la vez', async () => {
      const cashier = await newAdmin(alpha.store.id, 'tope-si');
      const partner = await newAdmin(alpha.store.id, 'tope-si-2');
      await openShift(cashier, alpha.store.id, 'tope');
      await openShift(partner, alpha.store.id, 'tope-2');
      const id = await openingBalance(await customer('Pablo'), { amount: 100_000 });

      const over = await abonar(cashier, id, { paymentMethodId: cashId, amount: 100_001 });
      const both = await Promise.all([
        abonar(cashier, id, { paymentMethodId: cashId, amount: 60_000 }),
        abonar(partner, id, { paymentMethodId: cashId, amount: 60_000 }),
      ]);

      expect(over.status).toBe(422);
      expect(over.body.detail).toBe('El abono supera el saldo por cobrar de $ 100.000');
      expect(both.map((res) => res.status).sort()).toEqual([201, 422]);
      expect((await detail(id)).balance).toBe(40_000);
    });

    it('un cambio de tienda a la vez deja en la Bitácora la tienda con la que quedó el saldo', async () => {
      const owner = alpha.owner;
      await openShift(owner, alpha.store.id, 'tienda-cambia');
      const id = await openingBalance(await customer('Rosa'));
      const hold = holdBalance(id, norteId);
      await hold.ready;

      const pending = abonar(owner, id, { paymentMethodId: cashId, amount: 20_000 });
      await new Promise((resolve) => setTimeout(resolve, 400));
      hold.release();
      await hold.done;
      const res = await pending;
      const created = await db.auditLog.findFirstOrThrow({
        where: {
          organizationId: alpha.organization.id,
          metadata: { path: ['event'], equals: 'sale_payment.created' },
          newValues: { path: ['customerOpeningBalanceId'], equals: id },
        },
      });

      expect(res.status).toBe(201);
      expect(created.storeId).toBe(norteId);
    });

    it('si el saldo pasa a otra tienda mientras el administrador abona, ya no lo ve y no guarda nada', async () => {
      const cashier = await newAdmin(alpha.store.id, 'tienda-sale-si');
      await openShift(cashier, alpha.store.id, 'tienda-sale');
      const id = await openingBalance(await customer('Dora'));
      const hold = holdBalance(id, norteId);
      await hold.ready;

      const pending = abonar(cashier, id, { paymentMethodId: cashId, amount: 20_000 });
      await new Promise((resolve) => setTimeout(resolve, 400));
      hold.release();
      await hold.done;
      const res = await pending;

      expect(res.status).toBe(404);
      expect((await detail(id)).payments).toEqual([]);
    });

    it('un abono repartido a la vez que un abono suelto al mismo saldo nunca cobra de más', async () => {
      const cashier = await newAdmin(alpha.store.id, 'carrera-si');
      const partner = await newAdmin(alpha.store.id, 'carrera-si-2');
      await openShift(cashier, alpha.store.id, 'carrera');
      await openShift(partner, alpha.store.id, 'carrera-2');
      const marta = await customer('Marta');
      const id = await openingBalance(marta, { amount: 100_000 });

      const [splitRes, single] = await Promise.all([
        send('post', SPLIT, cashier, {
          id: marta,
          key: randomUUID(),
          body: { amount: 70_000, paymentMethodId: cashId, allocation: [{ openingBalanceId: id, amount: 70_000 }] },
        }),
        abonar(partner, id, { paymentMethodId: cashId, amount: 60_000 }),
      ]);

      const outcome = [splitRes.status, single.status];
      expect([[201, 422], [409, 201], [422, 201]]).toContainEqual(outcome);
      expect((await detail(id)).balance).toBe(outcome[0] === 201 ? 30_000 : 40_000);
    });

    it('sin turno abierto responde 409 y no guarda nada; Crédito se rechaza', async () => {
      const cashier = await newAdmin(alpha.store.id, 'sinturno-si');
      const id = await openingBalance(await customer('Óscar'));

      const noShift = await abonar(cashier, id, { paymentMethodId: cashId, amount: 10_000 });
      await openShift(cashier, alpha.store.id, 'sinturno');
      const credit = await db.paymentMethod.create({ data: { organizationId: alpha.organization.id, name: 'Fiado', type: 'CREDIT' } });
      const onCredit = await abonar(cashier, id, { paymentMethodId: credit.id, amount: 10_000 });

      expect(noShift.status).toBe(409);
      expect(noShift.body.detail).toBe('Un abono en efectivo exige un turno abierto. Abre un turno para registrarlo');
      expect(onCredit.status).toBe(422);
      expect((await detail(id)).payments).toEqual([]);
    });

    it('la misma clave no cobra dos veces', async () => {
      const cashier = await newAdmin(alpha.store.id, 'clave-si');
      await openShift(cashier, alpha.store.id, 'clave');
      const id = await openingBalance(await customer('Sara'));
      const key = randomUUID();

      const first = await abonar(cashier, id, { paymentMethodId: cashId, amount: 10_000 }, key);
      const again = await abonar(cashier, id, { paymentMethodId: cashId, amount: 10_000 }, key);

      expect(first.status).toBe(201);
      expect(again.status).toBe(201);
      expect((await detail(id)).payments).toHaveLength(1);
    });
  });

  describe('corregir y borrar', () => {
    it('con el turno abierto se corrige y se borra, y queda en la Bitácora', async () => {
      const cashier = await newAdmin(alpha.store.id, 'corregir-si');
      await openShift(cashier, alpha.store.id, 'corregir');
      const id = await openingBalance(await customer('Elena'));
      const paymentId = (await abonar(cashier, id, { paymentMethodId: cashId, amount: 50_000 })).body.payments[0].id as string;

      const fixed = await send('patch', PAYMENT, cashier, { id, paymentId, key: randomUUID(), body: { amount: 45_000 } });
      const over = await send('patch', PAYMENT, cashier, { id, paymentId, key: randomUUID(), body: { amount: 150_001 } });
      const removed = await send('delete', PAYMENT, cashier, { id, paymentId, key: randomUUID() });
      const events = await db.auditLog.findMany({
        where: { organizationId: alpha.organization.id, targetId: paymentId },
        orderBy: { createdAt: 'asc' },
      });

      expect(fixed.status).toBe(200);
      expect(fixed.body).toMatchObject({ paid: 45_000, balance: 105_000 });
      expect(over.status).toBe(422);
      expect(removed.status).toBe(200);
      expect(removed.body).toMatchObject({ paid: 0, balance: 150_000, payments: [], canChange: false });
      expect(await detail(id)).toMatchObject({ canChange: true });
      expect(events.map((event) => (event.metadata as { event: string }).event)).toEqual([
        'sale_payment.created',
        'sale_payment.updated',
        'sale_payment.deleted',
      ]);
      expect(events[0]?.newValues).toMatchObject({ customerOpeningBalanceId: id, amount: 50_000 });
      expect(events[0]?.storeId).toBe(alpha.store.id);
    });

    it('corregir o borrar con la misma clave no repite el cambio ni la Bitácora; con otro cuerpo se rechaza', async () => {
      const cashier = await newAdmin(alpha.store.id, 'clave-corr-si');
      await openShift(cashier, alpha.store.id, 'clave-corr');
      const id = await openingBalance(await customer('Lucía'));
      const paymentId = (await abonar(cashier, id, { paymentMethodId: cashId, amount: 50_000 })).body.payments[0].id as string;
      const fixKey = randomUUID();
      const removeKey = randomUUID();

      const fixed = await send('patch', PAYMENT, cashier, { id, paymentId, key: fixKey, body: { amount: 40_000 } });
      const fixedAgain = await send('patch', PAYMENT, cashier, { id, paymentId, key: fixKey, body: { amount: 40_000 } });
      const otherBody = await send('patch', PAYMENT, cashier, { id, paymentId, key: fixKey, body: { amount: 30_000 } });
      const removed = await send('delete', PAYMENT, cashier, { id, paymentId, key: removeKey });
      const removedAgain = await send('delete', PAYMENT, cashier, { id, paymentId, key: removeKey });
      const removedNew = await send('delete', PAYMENT, cashier, { id, paymentId, key: randomUUID() });
      const events = await db.auditLog.findMany({ where: { organizationId: alpha.organization.id, targetId: paymentId }, orderBy: { createdAt: 'asc' } });

      expect([fixed.status, fixedAgain.status]).toEqual([200, 200]);
      expect(fixedAgain.body).toEqual(fixed.body);
      expect(fixed.body).toMatchObject({ paid: 40_000, balance: 110_000 });
      expect(otherBody.status).toBe(422);
      expect(otherBody.body.detail).toBe('Esta Idempotency-Key ya se usó con otra petición');
      expect([removed.status, removedAgain.status]).toEqual([200, 200]);
      expect(removedAgain.body).toEqual(removed.body);
      expect(removedNew.status).toBe(404);
      expect(events.map((event) => (event.metadata as { event: string }).event)).toEqual([
        'sale_payment.created',
        'sale_payment.updated',
        'sale_payment.deleted',
      ]);
    });

    it('con el turno cerrado no se corrige ni se borra, tampoco directo en la base', async () => {
      const cashier = await newAdmin(alpha.store.id, 'cerrado-si');
      const { shiftId } = await openShift(cashier, alpha.store.id, 'cerrado');
      const id = await openingBalance(await customer('Mario'));
      const paymentId = (await abonar(cashier, id, { paymentMethodId: cashId, amount: 50_000 })).body.payments[0].id as string;
      await send('post', COUNT, cashier, { id: shiftId, key: randomUUID(), body: { countedCash: 150_000 } });
      await send('post', CLOSE, cashier, { id: shiftId, key: randomUUID(), body: {} });

      const fixed = await send('patch', PAYMENT, cashier, { id, paymentId, key: randomUUID(), body: { amount: 10_000 } });
      const removed = await send('delete', PAYMENT, alpha.owner, { id, paymentId, key: randomUUID() });
      const after = await detail(id, cashier);

      expect(fixed.status).toBe(409);
      expect(removed.status).toBe(409);
      expect(after.payments[0].lockReason).toEqual(expect.any(String));
      await expect(db.salePayment.update({ where: { id: paymentId }, data: { isDeleted: true } })).rejects.toThrow(/cerrado/);
    });

    it('otro administrador no corrige un abono de otro turno', async () => {
      const cashier = await newAdmin(alpha.store.id, 'propio-si');
      const other = await newAdmin(alpha.store.id, 'ajeno-si');
      await openShift(cashier, alpha.store.id, 'propio');
      await openShift(other, alpha.store.id, 'ajeno');
      const id = await openingBalance(await customer('Nora'));
      const paymentId = (await abonar(cashier, id, { paymentMethodId: cashId, amount: 5_000 })).body.payments[0].id as string;

      const res = await send('delete', PAYMENT, other, { id, paymentId, key: randomUUID() });

      expect(res.status).toBe(403);
      expect((await detail(id, other)).payments[0].lockReason).toEqual(expect.any(String));
    });
  });

  describe('un saldo inicial con abonos', () => {
    it('ya no se edita ni se borra', async () => {
      const cashier = await newAdmin(alpha.store.id, 'bloqueo-si');
      await openShift(cashier, alpha.store.id, 'bloqueo');
      const id = await openingBalance(await customer('Gloria'));
      await abonar(cashier, id, { paymentMethodId: cashId, amount: 1_000 });

      const edited = await send('patch', OPENING_BALANCE, alpha.owner, { id, body: { amount: 200_000 } });
      const removed = await send('delete', OPENING_BALANCE, alpha.owner, { id });
      const after = await detail(id);

      expect(edited.status).toBe(409);
      expect(edited.body.detail).toBe('Este saldo inicial ya tiene abonos: no se puede editar ni borrar');
      expect(removed.status).toBe(409);
      expect(after).toMatchObject({ amount: 150_000, canChange: false, paid: 1_000, balance: 149_000 });
    });

    it('cuando se pagó completo sale de Cuentas por cobrar y la cuenta muestra el abono', async () => {
      const cashier = await newAdmin(alpha.store.id, 'completo-si');
      await openShift(cashier, alpha.store.id, 'completo');
      const lina = await customer('Lina');
      const id = await openingBalance(lina, { amount: 80_000 });

      await abonar(cashier, id, { paymentMethodId: transferId, amount: 80_000 });
      const list = (await send('get', RECEIVABLE, alpha.owner)).body;
      const account = (await send('get', ACCOUNT, alpha.owner, { id: lina })).body;

      expect(list.customers.find((row: { customer: { id: string } | null }) => row.customer?.id === lina)).toBeUndefined();
      expect(account.summary.balance).toBe(0);
      expect(account.payments).toEqual([
        expect.objectContaining({ amount: 80_000, sale: null, openingBalance: { id }, store: { id: alpha.store.id, name: 'Centro' } }),
      ]);
    });
  });

  describe('el abono repartido', () => {
    it('incluye los saldos iniciales por vencimiento, con las ventas', async () => {
      const cashier = await newAdmin(alpha.store.id, 'reparto-si');
      const counter = await openShift(cashier, alpha.store.id, 'reparto');
      const product = await db.product.create({
        data: { organizationId: alpha.organization.id, name: 'Arroz reparto', costPrice: 1_000, salePrice: 10_000, currentStock: 1_000 },
      });
      const seller = await db.seller.create({ data: { organizationId: alpha.organization.id, name: 'Vendedora reparto' } });
      const marta = await customer('Marta');
      const sold = await send('post', '/api/v1/sales', cashier, {
        key: randomUUID(),
        body: {
          sellerId: seller.id,
          customerId: marta,
          status: 'CREDIT',
          dueDate: '2027-01-02',
          saleDate: '2026-12-18T10:00:00-05:00',
          items: [{ productId: product.id, quantity: 12 }],
          payments: [],
        },
      });
      const openingId = await openingBalance(marta, { amount: 80_000, dueDate: '2026-12-12' });

      const preview = await send('get', PREVIEW, cashier, { id: marta, query: { amount: 150_000 } });
      const split = await send('post', SPLIT, cashier, {
        id: marta,
        key: randomUUID(),
        body: {
          amount: 150_000,
          paymentMethodId: cashId,
          allocation: [
            { openingBalanceId: openingId, amount: 80_000 },
            { saleId: sold.body.id, amount: 70_000 },
          ],
        },
      });
      const counted = await send('post', COUNT, cashier, { id: counter.shiftId, key: randomUUID(), body: { countedCash: 250_000 } });

      expect(preview.status).toBe(200);
      expect(preview.body.balance).toBe(200_000);
      expect(preview.body.lines).toEqual([
        expect.objectContaining({ kind: 'OPENING_BALANCE', openingBalanceId: openingId, saleId: null, saleNumber: null, dueDate: '2026-12-12', state: 'OVERDUE', amount: 80_000, remaining: 0 }),
        expect.objectContaining({ kind: 'SALE', saleId: sold.body.id, openingBalanceId: null, amount: 70_000, remaining: 50_000 }),
      ]);
      expect(split.status).toBe(201);
      expect(split.body).toMatchObject({ amount: 150_000, balance: 50_000 });
      expect(split.body.payments).toEqual([
        expect.objectContaining({ kind: 'OPENING_BALANCE', openingBalanceId: openingId, saleId: null, amount: 80_000, remaining: 0 }),
        expect.objectContaining({ kind: 'SALE', saleId: sold.body.id, openingBalanceId: null, amount: 70_000, remaining: 50_000 }),
      ]);
      expect(await detail(openingId)).toMatchObject({ paid: 80_000, balance: 0, canChange: false });
      expect(counted.body.count).toEqual({ countedCash: 250_000, expectedCash: 250_000, difference: 0 });
    });

    it('si el reparto no va primero al saldo inicial que vence antes es un conflicto y no guarda nada', async () => {
      const cashier = await newAdmin(alpha.store.id, 'viejo-si');
      await openShift(cashier, alpha.store.id, 'viejo');
      const ana = await customer('Ana');
      const later = await openingBalance(ana, { amount: 30_000, dueDate: '2027-01-15' });
      const sooner = await openingBalance(ana, { amount: 20_000, dueDate: '2026-12-01' });

      const res = await send('post', SPLIT, cashier, {
        id: ana,
        key: randomUUID(),
        body: { amount: 10_000, paymentMethodId: cashId, allocation: [{ openingBalanceId: later, amount: 10_000 }] },
      });

      expect(res.status).toBe(409);
      expect((await detail(later)).payments).toEqual([]);
      expect((await detail(sooner)).payments).toEqual([]);
    });

    it('rechaza una línea con venta y saldo inicial a la vez', async () => {
      const ana = await customer('Bea');
      const openingId = await openingBalance(ana, { amount: 30_000 });

      const res = await send('post', SPLIT, alpha.owner, {
        id: ana,
        key: randomUUID(),
        body: { amount: 10_000, paymentMethodId: cashId, allocation: [{ openingBalanceId: openingId, saleId: openingId, amount: 10_000 }] },
      });

      expect(res.status).toBe(422);
    });
  });

  describe('acceso', () => {
    it('el administrador de otra tienda no ve ni abona el saldo inicial; otra organización tampoco', async () => {
      const norteAdmin = await newAdmin(norteId, 'norte-si');
      await openShift(norteAdmin, norteId, 'norte');
      const betaCashier = beta.owner;
      await openShift(betaCashier, beta.store.id, 'beta', beta);
      const id = await openingBalance(await customer('Teresa'));

      const fromNorte = await abonar(norteAdmin, id, { paymentMethodId: cashId, amount: 1_000 });
      const fromBeta = await abonar(betaCashier, id, { paymentMethodId: betaCashId, amount: 1_000 });

      expect(fromNorte.status).toBe(404);
      expect(fromBeta.status).toBe(404);
      expect((await detail(id)).payments).toEqual([]);
    });
  });

  describe('la base', () => {
    it('exige que cada abono sea de una venta o de un saldo inicial, nunca de los dos ni de ninguno', async () => {
      const cashier = await newAdmin(alpha.store.id, 'base-si');
      const { shiftId } = await openShift(cashier, alpha.store.id, 'base');
      const id = await openingBalance(await customer('Raúl'));
      const sale = await db.sale.findFirstOrThrow({ where: { organizationId: alpha.organization.id }, select: { id: true } });
      const base = { organizationId: alpha.organization.id, paymentMethodId: cashId, shiftId, amount: 1_000 };

      await expect(db.salePayment.create({ data: base })).rejects.toThrow(/sale_payments_one_owner_check/);
      await expect(
        db.salePayment.create({ data: { ...base, saleId: sale.id, customerOpeningBalanceId: id } }),
      ).rejects.toThrow(/sale_payments_one_owner_check/);
      const created = await db.salePayment.create({ data: { paymentMethodId: cashId, shiftId, amount: 1_000, customerOpeningBalanceId: id } });
      expect(created.organizationId).toBe(alpha.organization.id);
    });
  });
});
