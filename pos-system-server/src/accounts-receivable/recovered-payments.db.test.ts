import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import type { HttpMethod } from '../contract/route.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Member, type Tenant } from '../test/fixtures.js';

const SALES = '/api/v1/sales';
const SALE = '/api/v1/sales/{id}';
const SALE_WRITE_OFF = '/api/v1/sales/{id}/write-off';
const SALE_PAYMENTS = '/api/v1/sales/{id}/payments';
const SALE_PAYMENT = '/api/v1/sales/{id}/payments/{paymentId}';
const RECEIVABLE = '/api/v1/accounts-receivable';
const PREVIEW = `${RECEIVABLE}/customers/{id}/payment-allocation`;
const OPENING_BALANCES = `${RECEIVABLE}/opening-balances`;
const OPENING_BALANCE = `${RECEIVABLE}/opening-balances/{id}`;
const OPENING_WRITE_OFF = `${RECEIVABLE}/opening-balances/{id}/write-off`;
const OPENING_PAYMENTS = `${RECEIVABLE}/opening-balances/{id}/payments`;
const OPENING_PAYMENT = `${RECEIVABLE}/opening-balances/{id}/payments/{paymentId}`;
const COUNT = '/api/v1/shifts/{id}/count';
const CASH_FLOW = '/api/v1/reports/financial/cash-flow';
const REASON = 'Se fue de la ciudad y no contesta el teléfono.';

const OCTOBER = new Date('2026-10-10T10:00:00-05:00');
const NOVEMBER = new Date('2026-11-10T11:00:00-05:00');
const MARKED = new Date('2026-12-15T09:30:00-05:00');
const FEBRUARY = new Date('2027-02-03T16:00:00-05:00');

interface Counter {
  member: Member;
  productId: string;
  sellerId: string;
  cashId: string;
  shiftId: string;
}

interface Payment {
  id: string;
  amount: number;
  recovered: boolean;
}

describe('recibir un abono de un saldo perdido (#913)', { timeout: 120_000 }, () => {
  const app = createApp({ webUrl: 'https://pos.example.test' });
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let beta: Tenant;
  let contract: OpenApiDocument;
  const cookies = new Map<string, string>();

  const at = (date: Date) => vi.setSystemTime(date);

  const as = async (member: Member) => {
    const slot = `${member.email}@${Date.now()}`;
    const cached = cookies.get(slot);
    if (cached) return cached;
    const cookie = await signIn(app, member.email);
    cookies.set(slot, cookie);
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

  const counter = async (label: string, member?: Member): Promise<Counter> => {
    const organizationId = alpha.organization.id;
    const cashier = member ?? (await fixtures.createUser(label));
    if (!member) {
      await db.membership.create({ data: { userId: cashier.id, organizationId, role: 'ADMIN', defaultStoreId: alpha.store.id } });
    }
    const caja = await db.cashRegister.create({ data: { organizationId, storeId: alpha.store.id, name: `Caja ${label}` } });
    const opened = await send('post', '/api/v1/shifts', cashier, { key: randomUUID(), body: { cashRegisterId: caja.id, base: 100_000 } });
    if (opened.status !== 201) throw new Error(`open ${opened.status}: ${opened.text}`);
    const product = await db.product.create({
      data: { organizationId, name: `Taladro ${label}`, costPrice: 65_000, salePrice: 100_000, currentStock: 50 },
    });
    const seller = await db.seller.create({ data: { organizationId, name: `Carlos ${label}` } });
    const cash = await db.paymentMethod.create({ data: { organizationId, name: `Efectivo ${label}`, type: 'CASH' } });
    return { member: cashier, productId: product.id, sellerId: seller.id, cashId: cash.id, shiftId: opened.body.id as string };
  };

  const customer = async (firstName: string) =>
    (await db.customer.create({ data: { organizationId: alpha.organization.id, firstName, lastName: `Herrera ${randomUUID().slice(0, 6)}` } })).id;

  const abonar = (by: Counter, saleId: string, amount: number) =>
    send('post', SALE_PAYMENTS, by.member, { id: saleId, key: randomUUID(), body: { paymentMethodId: by.cashId, amount } });

  const saleOf = async (saleId: string, member: Member = alpha.owner) => {
    const res = await send('get', SALE, member, { id: saleId });
    expect(res.status).toBe(200);
    return res.body;
  };

  const writeOff = (path: string, id: string) => send('post', path, alpha.owner, { id, key: randomUUID(), body: { reason: REASON } });

  const luis = async (seller: Counter) => {
    at(OCTOBER);
    const luisId = await customer('Luis');
    const sold = await send('post', SALES, seller.member, {
      key: randomUUID(),
      body: {
        sellerId: seller.sellerId,
        customerId: luisId,
        status: 'CREDIT',
        dueDate: '2026-11-10',
        saleDate: OCTOBER.toISOString(),
        items: [{ productId: seller.productId, quantity: 2 }],
        payments: [{ paymentMethodId: seller.cashId, amount: 70_000 }],
      },
    });
    if (sold.status !== 201) throw new Error(`sell ${sold.status}: ${sold.text}`);
    const saleId = sold.body.id as string;
    at(NOVEMBER);
    const november = await abonar(seller, saleId, 50_000);
    expect(november.status).toBe(201);
    at(MARKED);
    expect((await writeOff(SALE_WRITE_OFF, saleId)).status).toBe(201);
    at(FEBRUARY);
    const earlier = (november.body.payments as Payment[]).find((payment) => payment.amount === 50_000)?.id ?? '';
    return { luisId, saleId, earlier };
  };

  const recoveredOf = (body: { payments: Payment[] }) => body.payments.find((payment) => payment.recovered)?.id ?? '';

  let main: Counter;

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    at(OCTOBER);
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa-recuperado');
    beta = await fixtures.createTenant('beta-recuperado');
    main = await counter('alfa-recuperado-caja');
  });

  afterAll(async () => {
    vi.useRealTimers();
    await fixtures.cleanUp();
  });

  describe('una venta perdida', () => {
    it('pagar una parte: entra en el turno, cuenta como recuperado y el resto sigue perdido', async () => {
      const { luisId, saleId } = await luis(main);

      const res = await abonar(main, saleId, 50_000);

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        status: 'CREDIT',
        overdue: false,
        paid: 170_000,
        balance: 30_000,
        writeOff: { reason: REASON, markedAt: MARKED.toISOString(), lost: 80_000, recovered: 50_000, stillLost: 30_000 },
      });
      expect((res.body.payments as Payment[]).map((payment) => [payment.amount, payment.recovered])).toEqual([
        [70_000, false],
        [50_000, false],
        [50_000, true],
      ]);
      const recovered = (res.body.payments as (Payment & { shiftId: string; paymentDate: string })[]).find((payment) => payment.recovered);
      expect(recovered).toMatchObject({ shiftId: main.shiftId, paymentDate: FEBRUARY.toISOString() });
      const receivable = (await send('get', RECEIVABLE, alpha.owner)).body;
      expect(receivable.customers.find((row: { customer: { id: string } | null }) => row.customer?.id === luisId)).toBeUndefined();
      const preview = await send('get', PREVIEW, main.member, { id: luisId, query: { amount: 10_000 } });
      expect(preview.body.lines ?? []).toEqual([]);
    });

    it('pagar todo deja la venta pagada y todo lo perdido recuperado', async () => {
      const { saleId } = await luis(main);

      const res = await abonar(main, saleId, 80_000);

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        status: 'PAID',
        paid: 200_000,
        balance: 0,
        writeOff: { lost: 80_000, recovered: 80_000, stillLost: 0 },
      });
    });

    it('el propietario también lo recibe en su turno abierto', async () => {
      const { saleId } = await luis(main);
      const owner = await counter('alfa-recuperado-propietario', alpha.owner);

      const res = await abonar(owner, saleId, 20_000);

      expect(res.status).toBe(201);
      expect(res.body.writeOff).toMatchObject({ lost: 80_000, recovered: 20_000, stillLost: 60_000 });
      expect(res.body.payments.find((payment: Payment) => payment.recovered)).toMatchObject({ amount: 20_000, shiftId: owner.shiftId });
    });

    it('no supera lo que falta', async () => {
      const { saleId } = await luis(main);

      const res = await abonar(main, saleId, 90_000);

      expect(res.status).toBe(422);
      expect(res.body.detail).toBe('El abono supera el saldo por cobrar de $ 80.000');
      expect((await saleOf(saleId)).paid).toBe(120_000);
    });

    it('no tiene una fecha anterior al día en que se marcó; ese mismo día sí', async () => {
      const { saleId } = await luis(main);
      const paid = await abonar(main, saleId, 10_000);
      const recovered = recoveredOf(paid.body);
      const move = (paymentDate: string) =>
        send('patch', SALE_PAYMENT, main.member, { id: saleId, key: randomUUID(), paymentId: recovered, body: { paymentDate } });

      const before = await move('2026-12-14T23:00:00-05:00');
      const sameDay = await move('2026-12-15T08:00:00-05:00');

      expect(before.status).toBe(422);
      expect(before.body.detail).toBe('El abono no puede tener una fecha anterior al 15/12/2026, el día en que se dio por perdido');
      expect(sameDay.status).toBe(200);
      expect(await saleOf(saleId)).toMatchObject({ writeOff: { recovered: 10_000, stillLost: 70_000 } });
    });

    it('cuenta en el arqueo del turno y en Entradas y salidas de dinero del día del abono', async () => {
      const { saleId } = await luis(main);
      const cashier = await counter('alfa-recuperado-arqueo');
      const flowBefore = await send('get', CASH_FLOW, alpha.owner, { query: { from: '2027-02-03', to: '2027-02-03' } });

      expect((await abonar(cashier, saleId, 50_000)).status).toBe(201);

      const counted = await send('post', COUNT, cashier.member, { id: cashier.shiftId, key: randomUUID(), body: { countedCash: 150_000 } });
      expect(counted.status).toBe(200);
      expect(counted.body.count).toEqual({ countedCash: 150_000, expectedCash: 150_000, difference: 0 });
      const flow = await send('get', CASH_FLOW, alpha.owner, { query: { from: '2027-02-03', to: '2027-02-03' } });
      expect(flow.status).toBe(200);
      expect(flow.body.summary.cashInflows).toBe(flowBefore.body.summary.cashInflows + 50_000);
    });

    it('corregir y borrar el abono recuperado vuelve a calcular lo recuperado', async () => {
      const { saleId } = await luis(main);
      const paid = await abonar(main, saleId, 50_000);
      const recovered = recoveredOf(paid.body);

      const raised = await send('patch', SALE_PAYMENT, main.member, { id: saleId, key: randomUUID(), paymentId: recovered, body: { amount: 80_000 } });

      expect(raised.status).toBe(200);
      expect(await saleOf(saleId)).toMatchObject({ status: 'PAID', balance: 0, writeOff: { lost: 80_000, recovered: 80_000, stillLost: 0 } });

      const tooEarly = await send('patch', SALE_PAYMENT, main.member, {
        id: saleId,
        paymentId: recovered,
        body: { paymentDate: '2026-12-01T10:00:00-05:00' },
      });
      expect(tooEarly.status).toBe(422);

      const removed = await send('delete', SALE_PAYMENT, main.member, { id: saleId, key: randomUUID(), paymentId: recovered });

      expect(removed.status).toBe(200);
      expect(await saleOf(saleId)).toMatchObject({
        status: 'CREDIT',
        paid: 120_000,
        balance: 80_000,
        writeOff: { lost: 80_000, recovered: 0, stillLost: 80_000 },
      });
    });

    it('corregir o borrar un abono de antes de la marca, con su turno abierto, ajusta lo perdido', async () => {
      const { saleId, earlier } = await luis(main);
      expect((await abonar(main, saleId, 30_000)).status).toBe(201);

      const lowered = await send('patch', SALE_PAYMENT, main.member, { id: saleId, key: randomUUID(), paymentId: earlier, body: { amount: 40_000 } });

      expect(lowered.status).toBe(200);
      expect(await saleOf(saleId)).toMatchObject({ balance: 60_000, writeOff: { lost: 90_000, recovered: 30_000, stillLost: 60_000 } });

      const removed = await send('delete', SALE_PAYMENT, main.member, { id: saleId, key: randomUUID(), paymentId: earlier });

      expect(removed.status).toBe(200);
      expect(await saleOf(saleId)).toMatchObject({ balance: 100_000, writeOff: { lost: 130_000, recovered: 30_000, stillLost: 100_000 } });
    });

    it('deshacer después de un abono devuelve lo que falta a Cuentas por cobrar con su vencimiento', async () => {
      const { luisId, saleId } = await luis(main);
      expect((await abonar(main, saleId, 50_000)).status).toBe(201);

      const undone = await send('delete', SALE_WRITE_OFF, alpha.owner, { id: saleId });

      expect(undone.status).toBe(200);
      expect(undone.body).toMatchObject({ status: 'CREDIT', overdue: true, paid: 170_000, balance: 30_000, writeOff: null });
      expect((undone.body.payments as Payment[]).every((payment) => !payment.recovered)).toBe(true);
      const row = (await send('get', RECEIVABLE, alpha.owner)).body.customers.find(
        (found: { customer: { id: string } | null }) => found.customer?.id === luisId,
      );
      expect(row).toMatchObject({ balance: 30_000, overdue: 30_000 });
    });

    it('dos abonos a la vez que juntos pasan lo que falta: entra uno y el otro dice cuánto falta', async () => {
      const { saleId } = await luis(main);
      const other = await counter('alfa-recuperado-otro-cajero');

      const answers = await Promise.all([abonar(main, saleId, 50_000), abonar(other, saleId, 50_000)]);

      expect(answers.map((res) => res.status).sort()).toEqual([201, 422]);
      expect(answers.find((res) => res.status === 422)?.body.detail).toBe('El abono supera el saldo por cobrar de $ 30.000');
      expect(await saleOf(saleId)).toMatchObject({ paid: 170_000, writeOff: { recovered: 50_000, stillLost: 30_000 } });
    });

    it('reintentar con la misma clave no lo cobra dos veces', async () => {
      const { saleId } = await luis(main);
      const key = randomUUID();
      const body = { paymentMethodId: main.cashId, amount: 50_000 };

      const first = await send('post', SALE_PAYMENTS, main.member, { id: saleId, key, body });
      const again = await send('post', SALE_PAYMENTS, main.member, { id: saleId, key, body });

      expect([first.status, again.status]).toEqual([201, 201]);
      expect(again.body).toEqual(first.body);
      expect(await saleOf(saleId)).toMatchObject({ paid: 170_000, writeOff: { recovered: 50_000, stillLost: 30_000 } });
    });

    it('el administrador de otra tienda no le abona', async () => {
      const { saleId } = await luis(main);
      const organizationId = alpha.organization.id;
      const north = await db.store.create({ data: { organizationId, name: 'Tienda Norte', address: 'Calle 80' } });
      const stranger = await fixtures.createUser('alfa-recuperado-norte');
      await db.membership.create({ data: { userId: stranger.id, organizationId, role: 'ADMIN', defaultStoreId: north.id } });

      const res = await send('post', SALE_PAYMENTS, stranger, { id: saleId, key: randomUUID(), body: { paymentMethodId: main.cashId, amount: 10_000 } });

      expect(res.status).toBe(403);
      expect((await saleOf(saleId)).paid).toBe(120_000);
    });

    it('otra organización no le abona', async () => {
      const { saleId } = await luis(main);
      const cash = await db.paymentMethod.create({ data: { organizationId: beta.organization.id, name: 'Efectivo beta', type: 'CASH' } });

      const res = await send('post', SALE_PAYMENTS, beta.owner, { id: saleId, key: randomUUID(), body: { paymentMethodId: cash.id, amount: 10_000 } });

      expect(res.status).toBe(404);
      expect((await saleOf(saleId)).paid).toBe(120_000);
    });
  });

  describe('un saldo inicial perdido', () => {
    const lostOpeningBalance = async () => {
      at(OCTOBER);
      const created = await send('post', OPENING_BALANCES, alpha.owner, {
        key: randomUUID(),
        body: { customerId: await customer('Ferretería'), storeId: alpha.store.id, amount: 400_000, dueDate: '2026-10-02' },
      });
      expect(created.status).toBe(201);
      const id = created.body.id as string;
      at(NOVEMBER);
      const first = await send('post', OPENING_PAYMENTS, main.member, { id, key: randomUUID(), body: { paymentMethodId: main.cashId, amount: 100_000 } });
      expect(first.status).toBe(201);
      at(MARKED);
      expect((await writeOff(OPENING_WRITE_OFF, id)).status).toBe(201);
      at(FEBRUARY);
      return { id, earlier: first.body.payments[0].id as string };
    };

    const pay = (id: string, amount: number) =>
      send('post', OPENING_PAYMENTS, main.member, { id, key: randomUUID(), body: { paymentMethodId: main.cashId, amount } });

    it('una parte deja el resto perdido; el total lo deja pagado', async () => {
      const { id } = await lostOpeningBalance();

      const part = await pay(id, 150_000);

      expect(part.status).toBe(201);
      expect(part.body).toMatchObject({
        paid: 250_000,
        balance: 150_000,
        state: 'WRITTEN_OFF',
        writeOff: { lost: 300_000, recovered: 150_000, stillLost: 150_000 },
      });
      expect((part.body.payments as Payment[]).map((payment) => [payment.amount, payment.recovered])).toEqual([
        [150_000, true],
        [100_000, false],
      ]);

      expect((await pay(id, 160_000)).status).toBe(422);
      const early = await send('patch', OPENING_PAYMENT, main.member, {
        id,
        key: randomUUID(),
        paymentId: recoveredOf(part.body),
        body: { paymentDate: '2026-12-14T12:00:00-05:00' },
      });
      expect(early.status).toBe(422);
      expect(early.body.detail).toBe('El abono no puede tener una fecha anterior al 15/12/2026, el día en que se dio por perdido');
      const rest = await pay(id, 150_000);

      expect(rest.status).toBe(201);
      expect(rest.body).toMatchObject({ paid: 400_000, balance: 0, writeOff: { lost: 300_000, recovered: 300_000, stillLost: 0 } });
    });

    it('corregir y borrar sus abonos vuelve a calcular lo perdido y lo recuperado', async () => {
      const { id, earlier } = await lostOpeningBalance();
      const part = await pay(id, 150_000);
      const recovered = recoveredOf(part.body);

      expect((await send('patch', OPENING_PAYMENT, main.member, { id, key: randomUUID(), paymentId: recovered, body: { amount: 200_000 } })).status).toBe(200);
      expect((await send('patch', OPENING_PAYMENT, main.member, { id, key: randomUUID(), paymentId: earlier, body: { amount: 50_000 } })).status).toBe(200);

      expect((await send('get', OPENING_BALANCE, alpha.owner, { id })).body).toMatchObject({
        paid: 250_000,
        balance: 150_000,
        writeOff: { lost: 350_000, recovered: 200_000, stillLost: 150_000 },
      });

      expect((await send('delete', OPENING_PAYMENT, main.member, { id, key: randomUUID(), paymentId: recovered })).status).toBe(200);

      expect((await send('get', OPENING_BALANCE, alpha.owner, { id })).body).toMatchObject({
        balance: 350_000,
        writeOff: { lost: 350_000, recovered: 0, stillLost: 350_000 },
      });
    });
  });
});
