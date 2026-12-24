import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApiClient, newIdempotencyKey, unwrap } from '@pos/api-client';
import { addDaysToBusinessDay, businessDayKey } from '@pos/core/business-day';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import type { HttpMethod } from '../contract/route.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { listen } from '../test/listen.js';
import { createTenantFixtures, signIn, type Tenant } from '../test/fixtures.js';

const PURCHASES = '/api/v1/purchases';
const PURCHASE = '/api/v1/purchases/{id}';
const RECEIVE = '/api/v1/purchases/{id}/receive';
const CANCEL = '/api/v1/purchases/{id}/cancel';
const PAYMENTS = '/api/v1/purchases/{id}/payments';

interface Books {
  supplierId: string;
  shoes: string;
  cash: string;
  transfer: string;
  credit: string;
  closedMethod: string;
}

describe('pagos de una compra por HTTP', () => {
  const app = createApp();
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let beta: Tenant;
  let owner: string;
  let admin: string;
  let betaOwner: string;
  let contract: OpenApiDocument;
  let alphaBooks: Books;
  let betaBooks: Books;
  const today = businessDayKey(new Date());

  const send = async (
    method: HttpMethod,
    path: string,
    cookie: string,
    { id = '', body, key = randomUUID(), query }: { id?: string; body?: object; key?: string | null; query?: object } = {},
  ) => {
    let pending = request(app)[method](path.replace('{id}', id)).set('cookie', cookie);
    if (key) pending = pending.set('idempotency-key', key);
    if (query) pending = pending.query(query);
    const res = await (body ? pending.send(body) : pending);
    assertMatchesContract(contract, res, method, path);
    return res;
  };

  const booksFor = async (tenant: Tenant): Promise<Books> => {
    const organizationId = tenant.organization.id;
    const method = async (name: string, type: 'CASH' | 'TRANSFER' | 'CREDIT', isActive = true) =>
      (await db.paymentMethod.create({ data: { organizationId, name, type, isActive } })).id;
    return {
      supplierId: (await db.supplier.create({ data: { organizationId, name: 'Calzado del Valle' } })).id,
      shoes: (
        await db.product.create({
          data: { organizationId, name: 'Tenis blancos', costPrice: 100_000, salePrice: 250_000, currentStock: 0 },
        })
      ).id,
      cash: await method('Efectivo', 'CASH'),
      transfer: await method('Transferencia', 'TRANSFER'),
      credit: await method('Crédito', 'CREDIT'),
      closedMethod: await method('Cheque viejo', 'TRANSFER', false),
    };
  };

  const createPurchase = async (books = alphaBooks, cookie = owner, unitCost = 141_666.67, quantity = 24) => {
    const res = await send('post', PURCHASES, cookie, {
      body: { supplierId: books.supplierId, items: [{ productId: books.shoes, quantity, unitCost }] },
    });
    if (res.status !== 201) throw new Error(`create ${res.status}: ${res.text}`);
    return res.body.id as string;
  };
  const receive = (id: string, cookie = owner) => send('post', RECEIVE, cookie, { id });
  const receivedPurchase = async (books = alphaBooks, cookie = owner) => {
    const id = await createPurchase(books, cookie, 1_700_000, 2);
    const res = await receive(id, cookie);
    if (res.status !== 200) throw new Error(`receive ${res.status}: ${res.text}`);
    return id;
  };
  const pay = (id: string, body: object, cookie = owner, key?: string) =>
    send('post', PAYMENTS, cookie, key ? { id, body, key } : { id, body });
  const payment = (extra: object = {}, books = alphaBooks) => ({
    paymentDate: today,
    amount: 600_000,
    paymentMethodId: books.transfer,
    ...extra,
  });
  const detail = (id: string, cookie = owner) => send('get', PURCHASE, cookie, { id, key: null });
  const paymentsOf = (purchaseId: string) => db.supplierPayment.count({ where: { purchaseId } });

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa');
    beta = await fixtures.createTenant('beta');
    owner = await signIn(app, alpha.owner.email);
    admin = await signIn(app, alpha.admin.email);
    betaOwner = await signIn(app, beta.owner.email);
    alphaBooks = await booksFor(alpha);
    betaBooks = await booksFor(beta);
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  afterAll(async () => {
    const organizationId = { in: [alpha.organization.id, beta.organization.id] };
    await db.supplierPayment.deleteMany({ where: { organizationId } });
    await db.stockMovement.deleteMany({ where: { organizationId } });
    await db.purchaseItem.deleteMany({ where: { organizationId } });
    await db.purchase.deleteMany({ where: { organizationId } });
    await db.supplier.deleteMany({ where: { organizationId } });
    await fixtures.cleanUp();
  });

  describe('saldo por pagar', () => {
    it('una compra recibida debe su total, sin pagos', async () => {
      const id = await receivedPurchase();

      const res = await detail(id);

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ total: 3_400_000, paid: 0, balance: 3_400_000, paymentStatus: 'OWING', payments: [] });
    });

    it('una compra pendiente no debe nada', async () => {
      const id = await createPurchase();

      expect((await detail(id)).body).toMatchObject({ paid: 0, balance: 0, paymentStatus: null, payments: [] });
    });

    it('una compra recibida antes de los pagos queda sin datos de pago: no debe nada ni admite pagos', async () => {
      const id = await receivedPurchase();
      await db.purchase.update({ where: { id }, data: { paymentsTracked: false } });

      const shown = await detail(id);
      const paid = await pay(id, payment());

      expect(shown.body).toMatchObject({ paid: 0, balance: 0, paymentStatus: 'NO_PAYMENT_DATA' });
      expect(paid.status).toBe(409);
      expect(paid.body.detail).toBe(
        'Esta compra se recibió antes de registrar pagos en POS y no tiene datos de pago: no admite pagos',
      );
      expect(await paymentsOf(id)).toBe(0);
    });
  });

  describe('POST /purchases/{id}/payments', () => {
    it('registra un pago parcial sin turno y devuelve el pago y la compra con su saldo nuevo', async () => {
      const id = await receivedPurchase();

      const res = await pay(id, payment({ amount: 1_000_000, notes: '  Pago inicial  ' }));

      expect(res.status).toBe(201);
      expect(res.body.payment).toEqual({
        id: expect.any(String),
        paymentDate: today,
        amount: 1_000_000,
        paymentMethod: { id: alphaBooks.transfer, name: 'Transferencia', type: 'TRANSFER' },
        notes: 'Pago inicial',
        createdBy: { id: alpha.owner.id, name: alpha.owner.name },
        createdAt: expect.any(String),
      });
      expect(res.body.purchase).toMatchObject({ id, paid: 1_000_000, balance: 2_400_000, paymentStatus: 'OWING' });
      expect(res.body.purchase.payments).toEqual([res.body.payment]);
      expect(await db.cashShift.count({ where: { organizationId: alpha.organization.id } })).toBe(0);
    });

    it('el ejemplo de referencia: pago inicial y cuatro cuotas dejan la compra pagada', async () => {
      const id = await receivedPurchase();
      const days = ['2026-12-12', '2026-12-19', '2026-12-26', '2027-01-02', '2027-01-09'].map((day) =>
        day > today ? today : day,
      );
      const balances: number[] = [];

      for (const [index, paymentDate] of days.entries()) {
        const res = await pay(id, payment({ paymentDate, amount: index === 0 ? 1_000_000 : 600_000 }));
        expect(res.status).toBe(201);
        balances.push(res.body.purchase.balance);
      }

      expect(balances).toEqual([2_400_000, 1_800_000, 1_200_000, 600_000, 0]);
      const shown = (await detail(id)).body;
      expect(shown).toMatchObject({ paid: 3_400_000, balance: 0, paymentStatus: 'PAID' });
      expect(shown.payments.map((row: { paymentDate: string }) => row.paymentDate)).toEqual(days);
    });

    it('sin fecha es de hoy en Colombia, y acepta una fecha pasada', async () => {
      const id = await receivedPurchase();

      const now = await pay(id, { amount: 1, paymentMethodId: alphaBooks.cash });
      const before = await pay(id, payment({ paymentDate: addDaysToBusinessDay(today, -40) }));

      expect(now.body.payment.paymentDate).toBe(today);
      expect(before.body.payment.paymentDate).toBe(addDaysToBusinessDay(today, -40));
    });

    it('rechaza un monto mayor que el saldo con el saldo en el mensaje', async () => {
      const id = await receivedPurchase();
      await pay(id, payment({ amount: 2_800_000 }));

      const res = await pay(id, payment({ amount: 600_000.01 }));

      expect(res.status).toBe(422);
      expect(res.body.detail).toBe('El pago supera el saldo por pagar de la compra: $ 600.000');
      expect(await paymentsOf(id)).toBe(1);
    });

    it.each([
      ['un monto de cero', { amount: 0 }],
      ['un monto negativo', { amount: -100 }],
      ['más de dos decimales', { amount: 10.005 }],
      ['una fecha que no es un día', { paymentDate: '19-12-2026' }],
      ['un campo que no existe', { shiftId: randomUUID() }],
    ])('con %s responde 422 y no registra nada', async (_case, extra) => {
      const id = await receivedPurchase();

      const res = await pay(id, payment(extra));

      expect(res.status).toBe(422);
      expect(await paymentsOf(id)).toBe(0);
    });

    it('rechaza una fecha futura en hora de Colombia, aunque en UTC ya sea ese día', async () => {
      const id = await receivedPurchase();
      const utcDay = new Date().toISOString().slice(0, 10);
      vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${utcDay}T03:00:00.000Z`) });
      const colombiaDay = addDaysToBusinessDay(utcDay, -1);

      const future = await pay(id, payment({ paymentDate: utcDay }));
      const sameDay = await pay(id, payment({ paymentDate: colombiaDay }));

      expect(future.status).toBe(422);
      expect(future.body.detail).toBe('La fecha del pago no puede ser futura');
      expect(sameDay.status).toBe(201);
      expect(await paymentsOf(id)).toBe(1);
    });

    it.each([
      ['un medio de tipo crédito', () => alphaBooks.credit, 'Un pago a proveedor no se hace a crédito'],
      ['un medio inactivo', () => alphaBooks.closedMethod, 'El medio de pago no existe o está inactivo'],
      ['un medio de otra organización', () => betaBooks.cash, 'El medio de pago no existe o está inactivo'],
    ])('rechaza %s con su mensaje y no registra nada', async (_case, method, message) => {
      const id = await receivedPurchase();

      const res = await pay(id, payment({ paymentMethodId: method() }));

      expect(res.status).toBe(422);
      expect(res.body.detail).toBe(message);
      expect(await paymentsOf(id)).toBe(0);
    });

    it('a una compra cancelada responde 409', async () => {
      const id = await createPurchase();
      await send('post', CANCEL, owner, { id, body: { reason: 'Pedido duplicado' }, key: null });

      const res = await pay(id, payment());

      expect(res.status).toBe(409);
      expect(res.body.detail).toBe('No se puede pagar una compra cancelada');
    });

    it('una compra inexistente, borrada o de otra organización es 404', async () => {
      const gone = await receivedPurchase();
      await db.purchase.update({ where: { id: gone }, data: { isDeleted: true, deletedAt: new Date() } });
      const foreign = await receivedPurchase(betaBooks, betaOwner);

      const results = [await pay(randomUUID(), payment()), await pay(gone, payment()), await pay(foreign, payment())];

      expect(results.map((res) => res.status)).toEqual([404, 404, 404]);
      expect(await paymentsOf(foreign)).toBe(0);
    });

    it('se le puede pagar a un proveedor desactivado', async () => {
      const id = await receivedPurchase();
      await db.supplier.update({ where: { id: alphaBooks.supplierId }, data: { isActive: false } });
      try {
        const res = await pay(id, payment());

        expect(res.status).toBe(201);
        expect(res.body.purchase.balance).toBe(2_800_000);
      } finally {
        await db.supplier.update({ where: { id: alphaBooks.supplierId }, data: { isActive: true } });
      }
    });

    it('un pago en efectivo no toca el turno abierto: el efectivo esperado y los movimientos siguen igual', async () => {
      const id = await receivedPurchase();
      const caja = await db.cashRegister.create({
        data: { organizationId: alpha.organization.id, storeId: alpha.store.id, name: `Caja ${randomUUID()}` },
      });
      const opened = await send('post', '/api/v1/shifts', owner, { body: { cashRegisterId: caja.id, base: 200_000 } });
      expect(opened.status).toBe(201);
      const summary = async () => (await request(app).get('/api/v1/shifts/current/summary').set('cookie', owner)).body;
      const before = await summary();

      const res = await pay(id, payment({ amount: 150_000, paymentMethodId: alphaBooks.cash }));

      expect(res.status).toBe(201);
      expect(await summary()).toEqual(before);
      expect(await db.cashMovement.count({ where: { shiftId: opened.body.id } })).toBe(0);
    });

    it('queda en la Bitácora en la misma transacción, con la compra enlazada', async () => {
      const id = await receivedPurchase();
      const { purchaseNumber } = await db.purchase.findUniqueOrThrow({ where: { id } });

      const res = await pay(id, payment({ amount: 400_000, notes: 'Cuota' }));
      const rejected = await pay(id, payment({ amount: 9_000_000 }));

      const rows = await db.auditLog.findMany({ where: { targetType: 'supplier_payment', organizationId: alpha.organization.id, newValues: { path: ['purchaseId'], equals: id } } });
      expect(rejected.status).toBe(422);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        actorUserId: alpha.owner.id,
        targetId: res.body.payment.id,
        action: 'CREATE',
        metadata: { event: 'supplier_payment.created', channel: 'APP' },
        newValues: {
          purchaseId: id,
          supplierId: alphaBooks.supplierId,
          paymentDate: today,
          amount: 400_000,
          paymentMethodId: alphaBooks.transfer,
          notes: 'Cuota',
        },
      });
      const audit = await send('get', '/api/v1/audit-logs', owner, {
        query: { event: 'supplier_payment.created' },
        key: null,
      });
      const entry = audit.body.data.find((row: { id: string }) => row.id === rows[0]?.id);
      expect(entry).toMatchObject({
        eventLabel: 'Pago a proveedor registrado',
        theme: 'PURCHASES',
        description: expect.stringMatching(
          new RegExp(`^${purchaseNumber} por \\$\\s400\\.000 · ${today} · Transferencia · Cuota$`),
        ),
      });
      const shown = await send('get', '/api/v1/audit-logs/{id}', owner, { key: null, id: rows[0]?.id ?? '' });
      expect(shown.body.link).toEqual({ type: 'purchase', id, label: purchaseNumber });
    });

    it('repetir la misma Idempotency-Key no duplica el pago, aunque lleguen a la vez', async () => {
      const id = await receivedPurchase();
      const key = randomUUID();

      const [first, second] = await Promise.all([pay(id, payment(), owner, key), pay(id, payment(), owner, key)]);
      const again = await pay(id, payment(), owner, key);

      expect([first?.status, second?.status, again.status]).toEqual([201, 201, 201]);
      expect(second?.body).toEqual(first?.body);
      expect(again.body).toEqual(first?.body);
      expect(await paymentsOf(id)).toBe(1);
    });

    it('sin Idempotency-Key es 422', async () => {
      const id = await receivedPurchase();

      const res = await send('post', PAYMENTS, owner, { id, body: payment(), key: null });

      expect(res.status).toBe(422);
      expect(res.body.errors).toEqual([expect.objectContaining({ field: 'Idempotency-Key' })]);
    });

    it('dos pagos a la vez nunca pasan del saldo: uno entra y el otro se rechaza', async () => {
      const id = await receivedPurchase();

      const results = await Promise.all([pay(id, payment({ amount: 2_000_000 })), pay(id, payment({ amount: 2_000_000 }))]);

      expect(results.map((res) => res.status).sort()).toEqual([201, 422]);
      expect(results.find((res) => res.status === 422)?.body.detail).toBe(
        'El pago supera el saldo por pagar de la compra: $ 1.400.000',
      );
      expect((await detail(id)).body).toMatchObject({ paid: 2_000_000, balance: 1_400_000 });
    });
  });

  describe('anticipos', () => {
    it('una compra pendiente admite anticipos y no debe nada; al recibirla el saldo ya los descuenta', async () => {
      const id = await createPurchase(alphaBooks, owner, 1_700_000, 2);

      const advance = await pay(id, payment({ amount: 1_000_000 }));
      const pending = (await detail(id)).body;
      const received = await receive(id);

      expect(advance.status).toBe(201);
      expect(pending).toMatchObject({ status: 'PENDING', paid: 1_000_000, balance: 0, paymentStatus: null });
      expect(received.body).toMatchObject({ status: 'RECEIVED', paid: 1_000_000, balance: 2_400_000, paymentStatus: 'OWING' });
    });

    it('no admite un anticipo mayor que el total menos los anticipos', async () => {
      const id = await createPurchase(alphaBooks, owner, 1_700_000, 2);
      await pay(id, payment({ amount: 3_000_000 }));

      const res = await pay(id, payment({ amount: 400_000.5 }));

      expect(res.status).toBe(422);
      expect(res.body.detail).toBe('El anticipo supera lo que falta por pagar de la compra: $ 400.000');
      expect(await paymentsOf(id)).toBe(1);
    });

    it('si se pagó todo por anticipado, al recibirla queda pagada', async () => {
      const id = await createPurchase(alphaBooks, owner, 1_700_000, 2);
      await pay(id, payment({ amount: 3_400_000 }));

      const received = await receive(id);

      expect(received.body).toMatchObject({ paid: 3_400_000, balance: 0, paymentStatus: 'PAID' });
    });

    it('cancelar una compra con anticipos responde 409, la deja pendiente y pide borrarlos primero', async () => {
      const id = await createPurchase();
      await pay(id, payment({ amount: 500_000 }));

      const res = await send('post', CANCEL, owner, { id, body: { reason: 'El proveedor no tiene' }, key: null });

      expect(res.status).toBe(409);
      expect(res.body.detail).toBe(
        'La compra tiene pagos registrados. Para cancelarla, primero borra sus pagos',
      );
      expect((await detail(id)).body).toMatchObject({ status: 'PENDING', paid: 500_000 });
    });
  });

  describe('GET /purchases', () => {
    it('cada compra de la lista trae lo pagado, el saldo y su estado de pago', async () => {
      const owing = await receivedPurchase();
      await pay(owing, payment({ amount: 400_000 }));
      const paid = await receivedPurchase();
      await pay(paid, payment({ amount: 3_400_000 }));
      const untracked = await receivedPurchase();
      await db.purchase.update({ where: { id: untracked }, data: { paymentsTracked: false } });
      const pending = await createPurchase();

      const res = await send('get', PURCHASES, owner, { key: null, query: { limit: 100 } });

      const byId = new Map(res.body.data.map((row: { id: string }) => [row.id, row]));
      expect(byId.get(owing)).toMatchObject({ paid: 400_000, balance: 3_000_000, paymentStatus: 'OWING' });
      expect(byId.get(paid)).toMatchObject({ paid: 3_400_000, balance: 0, paymentStatus: 'PAID' });
      expect(byId.get(untracked)).toMatchObject({ paid: 0, balance: 0, paymentStatus: 'NO_PAYMENT_DATA' });
      expect(byId.get(pending)).toMatchObject({ paid: 0, balance: 0, paymentStatus: null });
    });

    it('filtra por estado de pago: con saldo, pagadas y sin datos de pago', async () => {
      const owing = await receivedPurchase(betaBooks, betaOwner);
      await pay(owing, payment({ amount: 3_399_999.99 }, betaBooks), betaOwner);
      const paid = await receivedPurchase(betaBooks, betaOwner);
      await pay(paid, payment({ amount: 3_400_000 }, betaBooks), betaOwner);
      const untracked = await receivedPurchase(betaBooks, betaOwner);
      await db.purchase.update({ where: { id: untracked }, data: { paymentsTracked: false } });
      const pending = await createPurchase(betaBooks, betaOwner);
      await pay(pending, payment({ amount: 100 }, betaBooks), betaOwner);
      const ids = async (paymentStatus: string) =>
        (await send('get', PURCHASES, betaOwner, { key: null, query: { paymentStatus, limit: 100 } })).body.data.map(
          (row: { id: string }) => row.id,
        );

      expect(await ids('OWING')).toContain(owing);
      expect(await ids('OWING')).not.toContain(paid);
      expect(await ids('OWING')).not.toContain(pending);
      expect(await ids('PAID')).toContain(paid);
      expect(await ids('PAID')).not.toContain(owing);
      expect(await ids('NO_PAYMENT_DATA')).toEqual([untracked]);
    });
  });

  it('el administrador recibe 403 al pagar y al ver compras, y nada cambia', async () => {
    const id = await receivedPurchase();

    const results = [
      await pay(id, payment(), admin),
      await detail(id, admin),
      await send('get', PURCHASES, admin, { key: null }),
    ];

    expect(results.map((res) => res.status)).toEqual([403, 403, 403]);
    expect(await paymentsOf(id)).toBe(0);
  });

  it('@pos/api-client registra un pago y lee el saldo nuevo', async () => {
    const id = await receivedPurchase(betaBooks, betaOwner);
    const server = await listen(app);
    try {
      const api = createApiClient({ baseUrl: server.url, getCookie: () => betaOwner });

      const created = await unwrap(
        api.POST('/api/v1/purchases/{id}/payments', {
          params: { path: { id }, header: { 'Idempotency-Key': newIdempotencyKey() } },
          body: { amount: 1_000_000, paymentMethodId: betaBooks.transfer },
        }),
      );
      const shown = await unwrap(api.GET('/api/v1/purchases/{id}', { params: { path: { id } } }));

      expect(created.purchase.balance).toBe(2_400_000);
      expect(shown).toMatchObject({ paid: 1_000_000, balance: 2_400_000, paymentStatus: 'OWING' });
      expect(shown.payments.map((row) => row.id)).toEqual([created.payment.id]);
    } finally {
      await server.close();
    }
  });
});
