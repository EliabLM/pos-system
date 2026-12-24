import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { addDaysToBusinessDay, businessDayKey } from '@pos/core/business-day';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import type { HttpMethod } from '../contract/route.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Tenant } from '../test/fixtures.js';

const OPENING_BALANCES = '/api/v1/opening-balances';
const OPENING_BALANCE = '/api/v1/opening-balances/{id}';
const PURCHASES = '/api/v1/purchases';
const PURCHASE = '/api/v1/purchases/{id}';
const RECEIVE = '/api/v1/purchases/{id}/receive';
const CANCEL = '/api/v1/purchases/{id}/cancel';
const PAYMENTS = '/api/v1/purchases/{id}/payments';
const PAYMENT = '/api/v1/purchases/{id}/payments/{paymentId}';
const PLAN = '/api/v1/purchases/{id}/payment-plan';
const STILL_OWED = '/api/v1/purchases/{id}/still-owed';
const SUPPLIER = '/api/v1/suppliers/{id}';

interface Books {
  supplierId: string;
  shoes: string;
  transfer: string;
}

describe('deudas que el negocio ya tenía por HTTP', () => {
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
  const daysFromToday = (days: number) => addDaysToBusinessDay(today, days);

  const send = async (
    method: HttpMethod,
    path: string,
    cookie: string,
    {
      id = '',
      paymentId = '',
      body,
      key = null,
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
    return {
      supplierId: (await db.supplier.create({ data: { organizationId, name: `Distribuidora La Sabana ${randomUUID()}` } })).id,
      shoes: (
        await db.product.create({
          data: { organizationId, name: 'Botas de cuero', costPrice: 100_000, salePrice: 250_000, currentStock: 4 },
        })
      ).id,
      transfer: (await db.paymentMethod.create({ data: { organizationId, name: `Transferencia ${randomUUID()}`, type: 'TRANSFER' } })).id,
    };
  };

  const openBalance = (body: object, { cookie = owner, key = randomUUID() as string | null } = {}) =>
    send('post', OPENING_BALANCES, cookie, { key, body });
  const opened = async (body: object = {}, books = alphaBooks, cookie = owner) => {
    const res = await openBalance({ supplierId: books.supplierId, amount: 450_000, date: daysFromToday(-24), ...body }, { cookie });
    if (res.status !== 201) throw new Error(`open ${res.status}: ${res.text}`);
    return res.body.id as string;
  };
  const pay = async (id: string, amount: number, paymentDate = today, books = alphaBooks, cookie = owner) => {
    const res = await send('post', PAYMENTS, cookie, {
      id,
      key: randomUUID(),
      body: { amount, paymentDate, paymentMethodId: books.transfer },
    });
    if (res.status !== 201) throw new Error(`pay ${res.status}: ${res.text}`);
    return res.body.payment.id as string;
  };
  const receivedPurchase = async (total = 865_000, books = alphaBooks, cookie = owner) => {
    const created = await send('post', PURCHASES, cookie, {
      key: randomUUID(),
      body: { supplierId: books.supplierId, items: [{ productId: books.shoes, quantity: 1, unitCost: total }] },
    });
    const id = created.body.id as string;
    const received = await send('post', RECEIVE, cookie, { id, key: randomUUID() });
    if (received.status !== 200) throw new Error(`receive ${received.status}: ${received.text}`);
    return id;
  };
  const untrackedPurchase = async (total = 865_000, books = alphaBooks, cookie = owner) => {
    const id = await receivedPurchase(total, books, cookie);
    await db.purchase.update({ where: { id }, data: { paymentsTracked: false } });
    return id;
  };
  const detail = (id: string, cookie = owner) => send('get', PURCHASE, cookie, { id });
  const weekly = (firstDate: string, installmentAmount = 600_000) => ({ frequency: 'WEEKLY', installmentAmount, firstDate });
  const auditOf = (event: string, targetId: string) =>
    db.auditLog.findMany({
      where: { organizationId: alpha.organization.id, targetId, metadata: { path: ['event'], equals: event } },
      orderBy: { createdAt: 'asc' },
    });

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
  afterAll(async () => {
    const organizationId = { in: [alpha.organization.id, beta.organization.id] };
    await db.supplierPayment.deleteMany({ where: { organizationId } });
    await db.stockMovement.deleteMany({ where: { organizationId } });
    await db.purchaseItem.deleteMany({ where: { organizationId } });
    await db.purchase.deleteMany({ where: { organizationId } });
    await db.supplier.deleteMany({ where: { organizationId } });
    await fixtures.cleanUp();
  });

  describe('saldo inicial', () => {
    it('el ejemplo de referencia: $ 3.400.000 de hace 24 días, $ 600.000 semanales y los pagos anotados con su fecha', async () => {
      const books = await booksFor(alpha);
      const created = await openBalance({
        supplierId: books.supplierId,
        amount: 3_400_000,
        date: daysFromToday(-24),
        notes: 'Caja de 24 pares, antes de POS',
        plan: weekly(daysFromToday(-17)),
      });
      const id = created.body.id as string;
      await pay(id, 1_000_000, daysFromToday(-24), books);
      for (const day of [-17, -10, -3]) await pay(id, 600_000, daysFromToday(day), books);
      const res = await detail(id);

      expect(created.status).toBe(201);
      expect(created.body).toMatchObject({
        kind: 'OPENING_BALANCE',
        status: 'RECEIVED',
        total: 3_400_000,
        notes: 'Caja de 24 pares, antes de POS',
        balanceDate: daysFromToday(-24),
        items: [],
        paid: 0,
        balance: 3_400_000,
        paymentStatus: 'OWING',
        plan: weekly(daysFromToday(-17)),
      });
      expect(res.body).toMatchObject({
        paid: 2_800_000,
        balance: 600_000,
        paymentStatus: 'OWING',
        overdue: 0,
        nextInstallment: { dueDate: daysFromToday(4), amount: 600_000 },
      });
      expect(res.body.installments).toEqual([
        { number: 1, dueDate: daysFromToday(-17), amount: 600_000, pending: 0, status: 'PAID' },
        { number: 2, dueDate: daysFromToday(-10), amount: 600_000, pending: 0, status: 'PAID' },
        { number: 3, dueDate: daysFromToday(-3), amount: 600_000, pending: 0, status: 'PAID' },
        { number: 4, dueDate: daysFromToday(4), amount: 600_000, pending: 600_000, status: 'UPCOMING' },
      ]);
    });

    it('no mueve el stock ni el costo promedio y no sale en la lista de compras', async () => {
      const books = await booksFor(alpha);
      const id = await opened({ amount: 3_400_000 }, books);
      await pay(id, 400_000, today, books);

      const product = await db.product.findUniqueOrThrow({ where: { id: books.shoes } });
      const movements = await db.stockMovement.count({ where: { productId: books.shoes } });
      const purchases = await send('get', PURCHASES, owner, { query: { supplierId: books.supplierId } });
      const balances = await send('get', PURCHASES, owner, { query: { supplierId: books.supplierId, kind: 'OPENING_BALANCE' } });

      expect({ stock: product.currentStock, cost: product.costPrice.toNumber(), movements }).toEqual({
        stock: 4,
        cost: 100_000,
        movements: 0,
      });
      expect(purchases.body.data).toEqual([]);
      expect(balances.body.data).toEqual([
        expect.objectContaining({ id, kind: 'OPENING_BALANCE', total: 3_400_000, paid: 400_000, balance: 3_000_000, itemCount: 0 }),
      ]);
    });

    it.each([
      ['un monto de 0', { amount: 0 }, 'amount', 'El monto debe ser mayor a 0'],
      ['un monto negativo', { amount: -5 }, 'amount', 'El monto debe ser mayor a 0'],
      ['una fecha futura', { date: daysFromToday(1) }, null, 'La fecha del saldo inicial no puede ser futura'],
      ['una fecha que no existe', { date: '2026-02-30' }, 'date', 'Usa el formato AAAA-MM-DD'],
    ])('rechaza %s con 422', async (_, change, field, message) => {
      const res = await openBalance({ supplierId: alphaBooks.supplierId, amount: 450_000, date: today, ...change });

      expect(res.status).toBe(422);
      if (field) expect(res.body.errors).toEqual([expect.objectContaining({ field, message })]);
      else expect(res.body.detail).toBe(message);
    });

    it('acepta la fecha de hoy y un proveedor desactivado', async () => {
      const books = await booksFor(alpha);
      await db.supplier.update({ where: { id: books.supplierId }, data: { isActive: false } });

      const res = await openBalance({ supplierId: books.supplierId, amount: 450_000, date: today });

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ balanceDate: today, balance: 450_000 });
    });

    it('un proveedor de otra organización o borrado es 422', async () => {
      const res = await openBalance({ supplierId: betaBooks.supplierId, amount: 450_000, date: today });

      expect(res.status).toBe(422);
      expect(res.body.detail).toBe('El proveedor especificado no existe');
    });

    it('exige Idempotency-Key y repetirla no crea otro saldo', async () => {
      const books = await booksFor(alpha);
      const body = { supplierId: books.supplierId, amount: 450_000, date: today };
      const key = randomUUID();

      const missing = await openBalance(body, { key: null });
      const [first, second] = await Promise.all([openBalance(body, { key }), openBalance(body, { key })]);

      expect(missing.status).toBe(422);
      expect(missing.body.errors).toEqual([expect.objectContaining({ field: 'Idempotency-Key' })]);
      expect(second?.body).toEqual(first?.body);
      expect(await db.purchase.count({ where: { supplierId: books.supplierId, isDeleted: false } })).toBe(1);
    });

    it('con un plan de más de 120 cuotas no crea nada', async () => {
      const books = await booksFor(alpha);

      const res = await openBalance({
        supplierId: books.supplierId,
        amount: 450_000,
        date: today,
        plan: weekly(today, 1_000),
      });

      expect(res.status).toBe(422);
      expect(await db.purchase.count({ where: { supplierId: books.supplierId } })).toBe(0);
    });

    it('se edita sin bajar de lo ya pagado', async () => {
      const id = await opened({ amount: 450_000, notes: 'Factura de noviembre' });
      await pay(id, 200_000);

      const below = await send('patch', OPENING_BALANCE, owner, { id, body: { amount: 199_999 } });
      const future = await send('patch', OPENING_BALANCE, owner, { id, body: { date: daysFromToday(1) } });
      const edited = await send('patch', OPENING_BALANCE, owner, {
        id,
        body: { amount: 200_000, date: daysFromToday(-30), notes: 'Factura 1187' },
      });

      expect(below.status).toBe(422);
      expect(below.body.detail).toBe('El saldo inicial no puede quedar por debajo de lo ya pagado: $ 200.000');
      expect(future.status).toBe(422);
      expect(edited.status).toBe(200);
      expect(edited.body).toMatchObject({
        total: 200_000,
        balanceDate: daysFromToday(-30),
        notes: 'Factura 1187',
        paid: 200_000,
        balance: 0,
        paymentStatus: 'PAID',
      });
      const [entry] = await auditOf('opening_balance.updated', id);
      expect(entry).toMatchObject({
        oldValues: { amount: 450_000, date: daysFromToday(-24), notes: 'Factura de noviembre' },
        newValues: { amount: 200_000, date: daysFromToday(-30), notes: 'Factura 1187' },
      });
    });

    it('editarlo sin cambios no deja registro', async () => {
      const id = await opened({ amount: 450_000 });

      const res = await send('patch', OPENING_BALANCE, owner, { id, body: { amount: 450_000 } });

      expect(res.status).toBe(200);
      expect(await auditOf('opening_balance.updated', id)).toEqual([]);
    });

    it('solo se borra si no tiene pagos', async () => {
      const id = await opened();
      const paymentId = await pay(id, 100_000);

      const blocked = await send('delete', OPENING_BALANCE, owner, { id });
      await send('delete', PAYMENT, owner, { id, paymentId });
      const removed = await send('delete', OPENING_BALANCE, owner, { id });
      const after = await detail(id);

      expect(blocked.status).toBe(409);
      expect(blocked.body.detail).toBe('El saldo inicial tiene pagos registrados. Para borrarlo, primero borra sus pagos');
      expect(removed.status).toBe(200);
      expect(after.status).toBe(404);
      expect(await auditOf('opening_balance.deleted', id)).toEqual([
        expect.objectContaining({ oldValues: expect.objectContaining({ amount: 450_000, date: daysFromToday(-24) }) }),
      ]);
    });

    it('una compra no se edita ni se borra como saldo inicial, y un saldo inicial no se recibe ni se cancela', async () => {
      const purchase = await receivedPurchase();
      const id = await opened();

      const edit = await send('patch', OPENING_BALANCE, owner, { id: purchase, body: { amount: 1 } });
      const remove = await send('delete', OPENING_BALANCE, owner, { id: purchase });
      const receive = await send('post', RECEIVE, owner, { id, key: randomUUID() });
      const cancel = await send('post', CANCEL, owner, { id, body: { reason: 'error' } });

      expect([edit.status, remove.status, receive.status, cancel.status]).toEqual([404, 404, 409, 409]);
      expect(cancel.body.detail).toBe('Un saldo inicial no se cancela: si no tiene pagos, bórralo');
    });

    it('los pagos se editan y el plan se cambia y se quita igual que en una compra', async () => {
      const id = await opened({ amount: 1_200_000 });
      const paymentId = await pay(id, 300_000, daysFromToday(-20));

      const edited = await send('patch', PAYMENT, owner, { id, paymentId, body: { amount: 200_000 } });
      const planned = await send('post', PLAN, owner, { id, body: weekly(daysFromToday(-14), 500_000) });
      const removed = await send('delete', PLAN, owner, { id });

      expect(edited.body.purchase).toMatchObject({ paid: 200_000, balance: 1_000_000 });
      expect(planned.body).toMatchObject({ overdue: 1_000_000, installments: [{ amount: 500_000 }, { amount: 500_000 }] });
      expect(removed.body).toMatchObject({ plan: null, overdue: 0, balance: 1_000_000 });
    });

    it('deja su registro en la Bitácora al crearlo', async () => {
      const id = await opened({ amount: 450_000, notes: 'Factura de noviembre' });

      const [entry] = await auditOf('opening_balance.created', id);
      const shown = await send('get', '/api/v1/audit-logs', owner, { query: { event: 'opening_balance.created' } });

      expect(entry).toMatchObject({
        newValues: expect.objectContaining({ supplierId: alphaBooks.supplierId, amount: 450_000, date: daysFromToday(-24) }),
      });
      expect(shown.body.data).toContainEqual(
        expect.objectContaining({ id: entry?.id, eventLabel: 'Saldo inicial anotado', theme: 'PURCHASES' }),
      );
    });

    it('el administrador recibe 403 y otra organización 404', async () => {
      const id = await opened();
      const body = { supplierId: alphaBooks.supplierId, amount: 450_000, date: today };

      const results = [
        await openBalance(body, { cookie: admin }),
        await send('patch', OPENING_BALANCE, admin, { id, body: { amount: 1 } }),
        await send('delete', OPENING_BALANCE, admin, { id }),
        await send('patch', OPENING_BALANCE, betaOwner, { id, body: { amount: 1 } }),
        await send('delete', OPENING_BALANCE, betaOwner, { id }),
        await detail(id, betaOwner),
      ];

      expect(results.map((res) => res.status)).toEqual([403, 403, 403, 404, 404, 404]);
      expect((await detail(id)).body).toMatchObject({ total: 450_000 });
    });

    it('un proveedor con saldos iniciales no se puede borrar y el mensaje propone desactivarlo', async () => {
      const books = await booksFor(alpha);
      await opened({}, books);

      const res = await send('delete', SUPPLIER, owner, { id: books.supplierId });

      expect(res.status).toBe(422);
      expect(res.body.detail).toBe(
        'No se puede eliminar el proveedor porque tiene compras o saldos iniciales registrados. Desactívalo en su lugar.',
      );
    });

    it('un saldo inicial borrado ya no impide borrar el proveedor', async () => {
      const books = await booksFor(alpha);
      const id = await opened({}, books);

      const removed = await send('delete', OPENING_BALANCE, owner, { id });
      const res = await send('delete', SUPPLIER, owner, { id: books.supplierId });

      expect(removed.status).toBe(200);
      expect(res.status).toBe(200);
    });

    it('en la Bitácora enlaza al saldo inicial con el nombre del proveedor, no con su número', async () => {
      const id = await opened();
      const [entry] = await auditOf('opening_balance.created', id);
      const supplier = await db.supplier.findUniqueOrThrow({ where: { id: alphaBooks.supplierId } });

      const res = await send('get', '/api/v1/audit-logs/{id}', owner, { id: entry?.id ?? '' });

      expect(res.body.link).toEqual({ type: 'purchase', id, label: supplier.name, kind: 'OPENING_BALANCE' });
    });
  });

  describe('Todavía la debo', () => {
    it('una compra Sin datos de pago marcada suma su total, admite pagos y plan, y se puede deshacer sin pagos', async () => {
      const id = await untrackedPurchase();

      const marked = await send('post', STILL_OWED, owner, { id });
      const planned = await send('post', PLAN, owner, { id, body: weekly(daysFromToday(-7), 500_000) });
      const undone = await send('delete', STILL_OWED, owner, { id });

      expect(marked.status).toBe(200);
      expect(marked.body).toMatchObject({ paymentStatus: 'OWING', balance: 865_000, paid: 0, stillOwed: true });
      expect(planned.body).toMatchObject({ overdue: 500_000 });
      expect(undone.status).toBe(200);
      expect(undone.body).toMatchObject({ paymentStatus: 'NO_PAYMENT_DATA', balance: 0, stillOwed: false, plan: null });
      expect((await auditOf('purchase.still_owed', id)).length).toBe(1);
      expect(await auditOf('purchase.still_owed_undone', id)).toEqual([
        expect.objectContaining({ oldValues: expect.objectContaining({ plan: weekly(daysFromToday(-7), 500_000) }) }),
      ]);
    });

    it('no se deshace mientras tenga pagos', async () => {
      const id = await untrackedPurchase();
      await send('post', STILL_OWED, owner, { id });
      await pay(id, 65_000, daysFromToday(-40));

      const res = await send('delete', STILL_OWED, owner, { id });

      expect(res.status).toBe(409);
      expect(res.body.detail).toBe('La compra tiene pagos registrados. Para deshacer la marca, primero borra sus pagos');
      expect((await detail(id)).body).toMatchObject({ paid: 65_000, balance: 800_000, stillOwed: true });
    });

    it('solo se marca una compra recibida Sin datos de pago y solo se deshace una marcada', async () => {
      const tracked = await receivedPurchase();
      const untracked = await untrackedPurchase();
      const balance = await opened();

      const results = [
        await send('post', STILL_OWED, owner, { id: tracked }),
        await send('post', STILL_OWED, owner, { id: balance }),
        await send('delete', STILL_OWED, owner, { id: tracked }),
        await send('delete', STILL_OWED, owner, { id: untracked }),
      ];
      await send('post', STILL_OWED, owner, { id: untracked });
      const twice = await send('post', STILL_OWED, owner, { id: untracked });

      expect(results.map((res) => res.status)).toEqual([409, 409, 409, 409]);
      expect(results[0]?.body.detail).toBe('Esta compra ya lleva sus pagos en POS');
      expect(results[2]?.body.detail).toBe('Esta compra no está marcada con Todavía la debo');
      expect(twice.status).toBe(409);
    });

    it('el administrador recibe 403 y otra organización 404', async () => {
      const id = await untrackedPurchase();

      const results = [
        await send('post', STILL_OWED, admin, { id }),
        await send('post', STILL_OWED, betaOwner, { id }),
        await send('delete', STILL_OWED, admin, { id }),
        await send('delete', STILL_OWED, betaOwner, { id }),
      ];

      expect(results.map((res) => res.status)).toEqual([403, 404, 403, 404]);
      expect((await detail(id)).body).toMatchObject({ paymentStatus: 'NO_PAYMENT_DATA' });
    });
  });
});
