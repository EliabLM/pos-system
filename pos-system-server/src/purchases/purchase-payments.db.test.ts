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
const PAYMENT = '/api/v1/purchases/{id}/payments/{paymentId}';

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
    {
      id = '',
      paymentId = '',
      body,
      key = randomUUID(),
      query,
    }: { id?: string; paymentId?: string; body?: object; key?: string | null; query?: object } = {},
  ) => {
    let pending = request(app)[method](path.replace('{id}', id).replace('{paymentId}', paymentId)).set('cookie', cookie);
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
  const edit = (id: string, paymentId: string, body: object, cookie = owner) =>
    send('patch', PAYMENT, cookie, { id, paymentId, body, key: null });
  const remove = (id: string, paymentId: string, cookie = owner) =>
    send('delete', PAYMENT, cookie, { id, paymentId, key: null });
  const paid = async (id: string, amount: number, extra: object = {}, books = alphaBooks, cookie = owner) => {
    const res = await pay(id, payment({ amount, ...extra }, books), cookie);
    if (res.status !== 201) throw new Error(`pay ${res.status}: ${res.text}`);
    return res.body.payment.id as string;
  };
  const auditOf = (event: string, targetId: string) =>
    db.auditLog.findMany({
      where: { organizationId: alpha.organization.id, targetId, metadata: { path: ['event'], equals: event } },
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
        receipts: [],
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

  describe('PATCH /purchases/{id}/payments/{paymentId}', () => {
    it('corrige monto, fecha y nota, y la compra devuelve su saldo nuevo', async () => {
      const id = await receivedPurchase();
      await paid(id, 1_000_000);
      const second = await paid(id, 600_000);
      const past = addDaysToBusinessDay(today, -3);

      const res = await edit(id, second, { amount: 800_000, paymentDate: past, notes: '  Cuota 1  ' });

      expect(res.status).toBe(200);
      expect(res.body.payment).toMatchObject({ id: second, amount: 800_000, paymentDate: past, notes: 'Cuota 1' });
      expect(res.body.payment.paymentMethod).toMatchObject({ id: alphaBooks.transfer });
      expect(res.body.purchase).toMatchObject({ id, paid: 1_800_000, balance: 1_600_000, paymentStatus: 'OWING' });
      expect(res.body.purchase.payments.map((row: { id: string }) => row.id)).toHaveLength(2);
    });

    it('el monto nuevo llega hasta el saldo más el pago mismo y ni un centavo más', async () => {
      const id = await receivedPurchase();
      await paid(id, 1_000_000);
      const second = await paid(id, 600_000);

      const over = await edit(id, second, { amount: 2_400_000.01 });
      const exact = await edit(id, second, { amount: 2_400_000 });

      expect(over.status).toBe(422);
      expect(over.body.detail).toBe('El pago supera el saldo por pagar de la compra: $ 2.400.000');
      expect(exact.status).toBe(200);
      expect(exact.body.purchase).toMatchObject({ paid: 3_400_000, balance: 0, paymentStatus: 'PAID' });
    });

    it('en una compra pendiente el tope es el total menos los demás anticipos', async () => {
      const id = await createPurchase(alphaBooks, owner, 1_700_000, 2);
      await paid(id, 500_000);
      const second = await paid(id, 1_000_000);

      const over = await edit(id, second, { amount: 2_900_001 });
      const exact = await edit(id, second, { amount: 2_900_000 });

      expect(over.status).toBe(422);
      expect(over.body.detail).toBe('El anticipo supera lo que falta por pagar de la compra: $ 2.900.000');
      expect(exact.status).toBe(200);
      expect(exact.body.purchase).toMatchObject({ status: 'PENDING', paid: 3_400_000, balance: 0 });
    });

    it('un pago conserva su medio aunque ya esté inactivo; cambiarlo exige uno activo y que no sea de crédito', async () => {
      const id = await receivedPurchase();
      const retired = await db.paymentMethod.create({
        data: { organizationId: alpha.organization.id, name: 'Giro antiguo', type: 'TRANSFER' },
      });
      const old = await paid(id, 400_000, { paymentMethodId: retired.id });
      await db.paymentMethod.update({ where: { id: retired.id }, data: { isActive: false } });

      const sameMethod = await edit(id, old, { amount: 450_000 });
      const toClosed = await edit(id, old, { paymentMethodId: alphaBooks.closedMethod });
      const toCredit = await edit(id, old, { paymentMethodId: alphaBooks.credit });
      const toBetas = await edit(id, old, { paymentMethodId: betaBooks.cash });
      const toCash = await edit(id, old, { paymentMethodId: alphaBooks.cash });

      expect(sameMethod.status).toBe(200);
      expect(sameMethod.body.payment.paymentMethod).toMatchObject({ id: retired.id, name: 'Giro antiguo' });
      expect(toClosed.status).toBe(422);
      expect(toClosed.body.detail).toBe('El medio de pago no existe o está inactivo');
      expect(toCredit.status).toBe(422);
      expect(toCredit.body.detail).toBe('Un pago a proveedor no se hace a crédito');
      expect(toBetas.status).toBe(422);
      expect(toBetas.body.detail).toBe('El medio de pago no existe o está inactivo');
      expect(toCash.status).toBe(200);
      expect(toCash.body.payment.paymentMethod).toMatchObject({ id: alphaBooks.cash });
    });

    it('un pago con fecha anterior conserva su fecha; una fecha futura o inválida se rechaza', async () => {
      const id = await receivedPurchase();
      const past = addDaysToBusinessDay(today, -10);
      const old = await paid(id, 400_000, { paymentDate: past });

      const kept = await edit(id, old, { amount: 410_000 });
      const future = await edit(id, old, { paymentDate: addDaysToBusinessDay(today, 1) });
      const invalid = await edit(id, old, { paymentDate: '2026-02-31' });

      expect(kept.body.payment).toMatchObject({ paymentDate: past, amount: 410_000 });
      expect(future.status).toBe(422);
      expect(future.body.detail).toBe('La fecha del pago no puede ser futura');
      expect(invalid.status).toBe(422);
    });

    it.each([
      ['un cuerpo vacío', {}],
      ['un monto de cero', { amount: 0 }],
      ['más de dos decimales', { amount: 10.005 }],
      ['un campo que no existe', { purchaseId: randomUUID() }],
    ])('con %s responde 422 y no cambia nada', async (_case, body) => {
      const id = await receivedPurchase();
      const first = await paid(id, 400_000);

      const res = await edit(id, first, body);

      expect(res.status).toBe(422);
      expect(await auditOf('supplier_payment.updated', first)).toHaveLength(0);
      expect((await detail(id)).body).toMatchObject({ paid: 400_000 });
    });

    it('acepta montos de miles de millones con dos decimales, al registrar y al editar', async () => {
      const id = await createPurchase(alphaBooks, owner, 9_000_000_000.12, 1);
      await receive(id);

      const created = await pay(id, payment({ amount: 9_000_000_000.12 }));
      const lowered = await edit(id, created.body.payment.id, { amount: 8_000_000_000.29 });
      const back = await edit(id, created.body.payment.id, { amount: 9_000_000_000.12 });

      expect(created.status).toBe(201);
      expect(created.body.purchase).toMatchObject({ paid: 9_000_000_000.12, balance: 0, paymentStatus: 'PAID' });
      expect(lowered.body.purchase).toMatchObject({ paid: 8_000_000_000.29, balance: 999_999_999.83 });
      expect(back.status).toBe(200);
      const bad = await edit(id, created.body.payment.id, { amount: 9_000_000_000.125 });
      expect(bad.status).toBe(422);
    });

    it('una edición sin cambios responde 200 y no deja registro en la Bitácora', async () => {
      const id = await receivedPurchase();
      const first = await paid(id, 400_000, { notes: 'Cuota' });

      const res = await edit(id, first, { amount: 400_000, paymentDate: today, notes: 'Cuota', paymentMethodId: alphaBooks.transfer });

      expect(res.status).toBe(200);
      expect(await auditOf('supplier_payment.updated', first)).toHaveLength(0);
    });

    it('la Bitácora guarda solo lo que cambió, con lo de antes, y enlaza la compra', async () => {
      const id = await receivedPurchase();
      const { purchaseNumber } = await db.purchase.findUniqueOrThrow({ where: { id } });
      const first = await paid(id, 600_000, { notes: 'Cuota' });

      await edit(id, first, { amount: 800_000, notes: 'Cuota' });
      await edit(id, first, { paymentMethodId: alphaBooks.cash, notes: null });

      const rows = await db.auditLog.findMany({
        where: { organizationId: alpha.organization.id, targetId: first, metadata: { path: ['event'], equals: 'supplier_payment.updated' } },
        orderBy: { createdAt: 'asc' },
      });
      expect(rows).toHaveLength(2);
      expect(rows[0]).toMatchObject({
        actorUserId: alpha.owner.id,
        action: 'UPDATE',
        targetType: 'supplier_payment',
        oldValues: { amount: 600_000 },
        newValues: { amount: 800_000 },
      });
      expect(rows[1]).toMatchObject({
        oldValues: { paymentMethodId: alphaBooks.transfer, notes: 'Cuota' },
        newValues: { paymentMethodId: alphaBooks.cash, notes: null },
      });
      const shown = await send('get', '/api/v1/audit-logs/{id}', owner, { key: null, id: rows[0]?.id ?? '' });
      expect(shown.body).toMatchObject({
        eventLabel: 'Pago a proveedor modificado',
        theme: 'PURCHASES',
        link: { type: 'purchase', id, label: purchaseNumber },
      });
      expect(shown.body.description).toMatch(new RegExp(`^${purchaseNumber} · monto \\$\\s600\\.000 → \\$\\s800\\.000$`));
    });

    it('un pago borrado, de otra compra, de otra organización o inexistente es 404', async () => {
      const id = await receivedPurchase();
      const other = await receivedPurchase();
      const first = await paid(id, 400_000);
      const gone = await paid(id, 100_000);
      await remove(id, gone);
      const foreign = await receivedPurchase(betaBooks, betaOwner);
      const foreignPayment = await paid(foreign, 100_000, {}, betaBooks, betaOwner);

      const results = [
        await edit(id, gone, { amount: 120_000 }),
        await edit(other, first, { amount: 120_000 }),
        await edit(foreign, foreignPayment, { amount: 120_000 }),
        await edit(id, foreignPayment, { amount: 120_000 }),
        await edit(id, randomUUID(), { amount: 120_000 }),
        await edit(randomUUID(), first, { amount: 120_000 }),
      ];

      expect(results.map((res) => res.status)).toEqual([404, 404, 404, 404, 404, 404]);
      expect((await detail(foreign, betaOwner)).body).toMatchObject({ paid: 100_000 });
      expect((await detail(id)).body).toMatchObject({ paid: 400_000 });
    });

    it('una edición y un pago nuevo a la vez nunca pasan del saldo', async () => {
      const id = await receivedPurchase();
      const first = await paid(id, 1_000_000);

      const results = await Promise.all([edit(id, first, { amount: 2_000_000 }), pay(id, payment({ amount: 2_000_000 }))]);

      expect(results.map((res) => res.status).filter((status) => status === 422)).toHaveLength(1);
      const { body } = await detail(id);
      expect(body.paid + body.balance).toBe(3_400_000);
      expect(body.balance).toBeGreaterThanOrEqual(0);
      expect([2_000_000, 3_000_000]).toContain(body.paid);
    });
  });

  describe('DELETE /purchases/{id}/payments/{paymentId}', () => {
    it('borra el pago de forma lógica y el saldo vuelve de inmediato', async () => {
      const id = await receivedPurchase();
      await paid(id, 1_000_000);
      const second = await paid(id, 600_000);

      const res = await remove(id, second);

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ id, paid: 1_000_000, balance: 2_400_000, paymentStatus: 'OWING' });
      expect(res.body.payments).toHaveLength(1);
      const row = await db.supplierPayment.findUniqueOrThrow({ where: { id: second } });
      expect(row).toMatchObject({ isDeleted: true, deletedAt: expect.any(Date), amount: expect.anything() });
      expect(Number(row.amount)).toBe(600_000);
      expect((await detail(id)).body.payments).toHaveLength(1);
    });

    it('borrar deja en la Bitácora cómo estaba el pago, y repetirlo es 404 sin otro registro', async () => {
      const id = await receivedPurchase();
      const { purchaseNumber } = await db.purchase.findUniqueOrThrow({ where: { id } });
      const first = await paid(id, 600_000, { notes: 'Cuota' });

      const res = await remove(id, first);
      const again = await remove(id, first);

      expect(res.status).toBe(200);
      expect(again.status).toBe(404);
      const rows = await auditOf('supplier_payment.deleted', first);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        actorUserId: alpha.owner.id,
        action: 'SOFT_DELETE',
        targetType: 'supplier_payment',
        oldValues: {
          purchaseId: id,
          purchaseNumber,
          supplierId: alphaBooks.supplierId,
          paymentDate: today,
          amount: 600_000,
          paymentMethodId: alphaBooks.transfer,
          notes: 'Cuota',
        },
      });
      const shown = await send('get', '/api/v1/audit-logs/{id}', owner, { key: null, id: rows[0]?.id ?? '' });
      expect(shown.body).toMatchObject({ eventLabel: 'Pago a proveedor borrado', link: { type: 'purchase', id } });
      expect(shown.body.description).toMatch(new RegExp(`^${purchaseNumber} por \\$\\s600\\.000 · ${today} · Transferencia · Cuota$`));
    });

    it('un pago de otra compra, de otra organización o inexistente es 404 y no se borra', async () => {
      const id = await receivedPurchase();
      const other = await receivedPurchase();
      const first = await paid(id, 400_000);

      const results = [
        await remove(other, first),
        await remove(id, randomUUID()),
        await remove(randomUUID(), first),
        await remove(id, first, betaOwner),
      ];

      expect(results.map((res) => res.status)).toEqual([404, 404, 404, 404]);
      expect((await detail(id)).body).toMatchObject({ paid: 400_000 });
    });

    it('con el único anticipo borrado, la compra pendiente ya se puede cancelar', async () => {
      const id = await createPurchase();
      const advance = await paid(id, 500_000);
      const blocked = await send('post', CANCEL, owner, { id, body: { reason: 'El proveedor no tiene' }, key: null });

      await remove(id, advance);
      const cancelled = await send('post', CANCEL, owner, { id, body: { reason: 'El proveedor no tiene' }, key: null });

      expect(blocked.status).toBe(409);
      expect(cancelled.status).toBe(200);
      expect(cancelled.body).toMatchObject({ status: 'CANCELLED', paid: 0, balance: 0 });
    });

    it('con otro anticipo todavía sin borrar, la cancelación sigue en 409', async () => {
      const id = await createPurchase();
      const first = await paid(id, 500_000);
      await paid(id, 200_000);
      await remove(id, first);

      const res = await send('post', CANCEL, owner, { id, body: { reason: 'x' }, key: null });

      expect(res.status).toBe(409);
      expect((await detail(id)).body).toMatchObject({ status: 'PENDING', paid: 200_000 });
    });
  });

  it('el administrador recibe 403 al editar y al borrar un pago, y nada cambia', async () => {
    const id = await receivedPurchase();
    const first = await paid(id, 400_000);

    const results = [await edit(id, first, { amount: 100_000 }, admin), await remove(id, first, admin)];

    expect(results.map((res) => res.status)).toEqual([403, 403]);
    expect((await detail(id)).body).toMatchObject({ paid: 400_000 });
  });

  it('el 404 de un pago de otra organización no revela si existe', async () => {
    const id = await receivedPurchase();
    const first = await paid(id, 400_000);

    const res = await edit(id, first, { amount: 100_000 }, betaOwner);

    expect(res.status).toBe(404);
    expect(await db.supplierPayment.count({ where: { id: first, isDeleted: false } })).toBe(1);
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
