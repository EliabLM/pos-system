import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
const PAYMENTS = '/api/v1/purchases/{id}/payments';
const PAYMENT = '/api/v1/purchases/{id}/payments/{paymentId}';
const PLAN = '/api/v1/purchases/{id}/payment-plan';
const DISCOUNTS = '/api/v1/purchases/{id}/discounts';
const DISCOUNT = '/api/v1/purchases/{id}/discounts/{discountId}';
const STILL_OWED = '/api/v1/purchases/{id}/still-owed';
const OPENING_BALANCES = '/api/v1/opening-balances';
const OPENING_BALANCE = '/api/v1/opening-balances/{id}';

interface Books {
  supplierId: string;
  shoes: string;
  transfer: string;
}

describe('rebajas del proveedor por HTTP', () => {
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
      child = '',
      body,
      key = null,
      query,
    }: { id?: string; child?: string; body?: object; key?: string | null; query?: object } = {},
  ) => {
    let pending = request(app)
      [method](path.replace('{id}', id).replace('{paymentId}', child).replace('{discountId}', child))
      .set('cookie', cookie);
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

  const receivedPurchase = async (total = 3_400_000, books = alphaBooks, cookie = owner) => {
    const created = await send('post', PURCHASES, cookie, {
      key: randomUUID(),
      body: { supplierId: books.supplierId, items: [{ productId: books.shoes, quantity: 1, unitCost: total }] },
    });
    if (created.status !== 201) throw new Error(`create ${created.status}: ${created.text}`);
    const id = created.body.id as string;
    const received = await send('post', RECEIVE, cookie, { id, key: randomUUID() });
    if (received.status !== 200) throw new Error(`receive ${received.status}: ${received.text}`);
    return id;
  };
  const pendingPurchase = async (total = 3_400_000) => {
    const created = await send('post', PURCHASES, owner, {
      key: randomUUID(),
      body: { supplierId: alphaBooks.supplierId, items: [{ productId: alphaBooks.shoes, quantity: 1, unitCost: total }] },
    });
    return created.body.id as string;
  };
  const opened = async (amount = 450_000) => {
    const res = await send('post', OPENING_BALANCES, owner, {
      key: randomUUID(),
      body: { supplierId: alphaBooks.supplierId, amount, date: daysFromToday(-24) },
    });
    if (res.status !== 201) throw new Error(`open ${res.status}: ${res.text}`);
    return res.body.id as string;
  };
  const pay = async (id: string, amount: number, paymentDate = today, books = alphaBooks) => {
    const res = await send('post', PAYMENTS, owner, {
      id,
      key: randomUUID(),
      body: { amount, paymentDate, paymentMethodId: books.transfer },
    });
    if (res.status !== 201) throw new Error(`pay ${res.status}: ${res.text}`);
    return res.body.payment.id as string;
  };
  const rebate = (id: string, body: object, cookie = owner, key: string | null = randomUUID()) =>
    send('post', DISCOUNTS, cookie, { id, body, key });
  const rebated = async (id: string, amount: number, reason = '2 pares dañados') => {
    const res = await rebate(id, { amount, reason });
    if (res.status !== 201) throw new Error(`rebate ${res.status}: ${res.text}`);
    return res.body.discount.id as string;
  };
  const edit = (id: string, discountId: string, body: object, cookie = owner) =>
    send('patch', DISCOUNT, cookie, { id, child: discountId, body });
  const remove = (id: string, discountId: string, cookie = owner) => send('delete', DISCOUNT, cookie, { id, child: discountId });
  const detail = (id: string, cookie = owner) => send('get', PURCHASE, cookie, { id });
  const setPlan = (id: string, body: object) => send('post', PLAN, owner, { id, body });
  const weekly = (firstDate: string, installmentAmount = 600_000) => ({ frequency: 'WEEKLY', installmentAmount, firstDate });
  const rebatesOf = (purchaseId: string) => db.supplierDiscount.count({ where: { purchaseId } });
  const auditOf = (event: string, targetId: string) =>
    db.auditLog.findMany({
      where: { organizationId: alpha.organization.id, targetId, metadata: { path: ['event'], equals: event } },
      orderBy: { createdAt: 'asc' },
    });
  const amountsOf = (body: { installments: { amount: number }[] }) => body.installments.map((row) => row.amount);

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
    await db.supplierDiscount.deleteMany({ where: { organizationId } });
    await db.supplierPayment.deleteMany({ where: { organizationId } });
    await db.stockMovement.deleteMany({ where: { organizationId } });
    await db.purchaseItem.deleteMany({ where: { organizationId } });
    await db.purchase.deleteMany({ where: { organizationId } });
    await db.supplier.deleteMany({ where: { organizationId } });
    await fixtures.cleanUp();
  });

  describe('registrar', () => {
    it('baja el saldo por pagar sin contar como pago y devuelve la rebaja y la compra', async () => {
      const id = await receivedPurchase();
      await pay(id, 1_000_000, daysFromToday(-12));

      const res = await rebate(id, { amount: 280_000, reason: '  2 pares dañados  ' });

      expect(res.status).toBe(201);
      expect(res.body.discount).toEqual({
        id: expect.any(String),
        discountDate: today,
        amount: 280_000,
        reason: '2 pares dañados',
        createdBy: { id: alpha.owner.id, name: alpha.owner.name },
        createdAt: expect.any(String),
      });
      expect(res.body.purchase).toMatchObject({
        id,
        total: 3_400_000,
        paid: 1_000_000,
        discounted: 280_000,
        balance: 2_120_000,
        paymentStatus: 'OWING',
      });
      expect(res.body.purchase.discounts).toEqual([res.body.discount]);
      expect(res.body.purchase.payments).toHaveLength(1);
    });

    it('el detalle y la lista traen lo rebajado y el saldo', async () => {
      const id = await receivedPurchase();
      await rebated(id, 400_000);

      const shown = await detail(id);
      const list = await send('get', PURCHASES, owner, { query: { limit: 100 } });

      expect(shown.body).toMatchObject({ discounted: 400_000, balance: 3_000_000 });
      expect(list.body.data.find((row: { id: string }) => row.id === id)).toMatchObject({
        discounted: 400_000,
        balance: 3_000_000,
        paymentStatus: 'OWING',
      });
    });

    it('una rebaja por todo el saldo deja la compra pagada', async () => {
      const id = await receivedPurchase(500_000);
      await pay(id, 200_000);

      const res = await rebate(id, { amount: 300_000, reason: 'Mercancía devuelta' });

      expect(res.status).toBe(201);
      expect(res.body.purchase).toMatchObject({ paid: 200_000, discounted: 300_000, balance: 0, paymentStatus: 'PAID' });
    });

    it('rechaza un monto mayor que el saldo con el saldo en el mensaje', async () => {
      const id = await receivedPurchase(1_000_000);
      await pay(id, 600_000);
      await rebated(id, 100_000);

      const res = await rebate(id, { amount: 300_000.01, reason: 'Se pasa' });

      expect(res.status).toBe(422);
      expect(res.body.detail).toBe('La rebaja supera el saldo por pagar de la compra: $ 300.000');
      expect(await rebatesOf(id)).toBe(1);
    });

    it.each([
      ['un monto de cero', { amount: 0, reason: 'x' }],
      ['un monto negativo', { amount: -100, reason: 'x' }],
      ['más de dos decimales', { amount: 10.005, reason: 'x' }],
      ['sin motivo', { amount: 100 }],
      ['un motivo en blanco', { amount: 100, reason: '   ' }],
      ['un motivo de más de 500 caracteres', { amount: 100, reason: 'a'.repeat(501) }],
      ['un campo que no existe', { amount: 100, reason: 'x', discountDate: today }],
    ])('con %s responde 422 y no registra nada', async (_case, body) => {
      const id = await receivedPurchase();

      const res = await rebate(id, body);

      expect(res.status).toBe(422);
      expect(await rebatesOf(id)).toBe(0);
    });

    it('en una compra pendiente, cancelada o sin datos de pago responde 409', async () => {
      const pending = await pendingPurchase();
      const cancelled = await pendingPurchase();
      await send('post', '/api/v1/purchases/{id}/cancel', owner, { id: cancelled, body: { reason: 'Duplicado' } });
      const untracked = await receivedPurchase();
      await db.purchase.update({ where: { id: untracked }, data: { paymentsTracked: false } });

      const results = [
        await rebate(pending, { amount: 1_000, reason: 'x' }),
        await rebate(cancelled, { amount: 1_000, reason: 'x' }),
        await rebate(untracked, { amount: 1_000, reason: 'x' }),
      ];

      expect(results.map((res) => res.status)).toEqual([409, 409, 409]);
      expect(results[0]?.body.detail).toBe('Una compra pendiente no admite rebajas: recíbela primero');
      expect(results[1]?.body.detail).toBe('No se puede rebajar una compra cancelada');
      expect(results[2]?.body.detail).toBe(
        'Esta compra se recibió antes de registrar pagos en POS y no tiene datos de pago: no admite rebajas',
      );
      expect(await rebatesOf(pending)).toBe(0);
    });

    it('sirve también en un saldo inicial', async () => {
      const id = await opened(450_000);

      const res = await rebate(id, { amount: 50_000, reason: 'Ajuste acordado' });

      expect(res.status).toBe(201);
      expect(res.body.purchase).toMatchObject({ kind: 'OPENING_BALANCE', discounted: 50_000, balance: 400_000 });
    });

    it('exige Idempotency-Key y repetirla no registra otra rebaja', async () => {
      const id = await receivedPurchase();
      const key = randomUUID();

      const missing = await rebate(id, { amount: 1_000, reason: 'x' }, owner, null);
      const first = await rebate(id, { amount: 1_000, reason: 'x' }, owner, key);
      const again = await rebate(id, { amount: 1_000, reason: 'x' }, owner, key);
      const other = await rebate(id, { amount: 2_000, reason: 'x' }, owner, key);

      expect(missing.status).toBe(422);
      expect([first.status, again.status]).toEqual([201, 201]);
      expect(again.body.discount.id).toBe(first.body.discount.id);
      expect(other.status).toBe(422);
      expect(await rebatesOf(id)).toBe(1);
    });

    it('una compra de otra organización o inexistente es 404 y el administrador recibe 403', async () => {
      const id = await receivedPurchase();
      const foreign = await receivedPurchase(1_000_000, betaBooks, betaOwner);

      const results = [
        await rebate(randomUUID(), { amount: 1_000, reason: 'x' }),
        await rebate(foreign, { amount: 1_000, reason: 'x' }),
        await rebate(id, { amount: 1_000, reason: 'x' }, admin),
      ];

      expect(results.map((res) => res.status)).toEqual([404, 404, 403]);
      expect(await rebatesOf(foreign)).toBe(0);
      expect(await rebatesOf(id)).toBe(0);
    });

    it('dos rebajas a la vez nunca pasan del saldo', async () => {
      const id = await receivedPurchase(1_000_000);

      const results = await Promise.all([
        rebate(id, { amount: 700_000, reason: 'a' }),
        rebate(id, { amount: 700_000, reason: 'b' }),
      ]);

      expect(results.map((res) => res.status).sort()).toEqual([201, 422]);
      expect((await detail(id)).body).toMatchObject({ discounted: 700_000, balance: 300_000 });
    });

    it('una rebaja y un pago a la vez nunca pasan del saldo', async () => {
      const id = await receivedPurchase(1_000_000);

      const results = await Promise.all([
        rebate(id, { amount: 700_000, reason: 'a' }),
        send('post', PAYMENTS, owner, {
          id,
          key: randomUUID(),
          body: { amount: 700_000, paymentDate: today, paymentMethodId: alphaBooks.transfer },
        }),
      ]);

      expect(results.map((res) => res.status).sort()).toEqual([201, 422]);
      const shown = (await detail(id)).body;
      expect(shown.paid + shown.discounted).toBe(700_000);
      expect(shown.balance).toBe(300_000);
    });
  });

  describe('lo que no cambia', () => {
    it('no cambia el stock, el costo promedio, ni las entradas y salidas de dinero ni Pérdidas y ganancias', async () => {
      const id = await receivedPurchase(1_000_000);
      await pay(id, 400_000);
      const range = { from: daysFromToday(-60), to: today };
      const reports = async () => [
        (await send('get', '/api/v1/reports/financial/cash-flow', owner, { query: range })).body,
        (await send('get', '/api/v1/reports/financial/profit-loss', owner, { query: range })).body,
      ];
      const product = () => db.product.findUniqueOrThrow({ where: { id: alphaBooks.shoes } });
      const productBefore = await product();
      const reportsBefore = await reports();
      const movementsBefore = await db.stockMovement.count({ where: { organizationId: alpha.organization.id } });

      await rebated(id, 250_000);

      const productAfter = await product();
      expect(productAfter.currentStock).toBe(productBefore.currentStock);
      expect(productAfter.costPrice.toString()).toBe(productBefore.costPrice.toString());
      expect(await reports()).toEqual(reportsBefore);
      expect(await db.stockMovement.count({ where: { organizationId: alpha.organization.id } })).toBe(movementsBefore);
      expect(await db.cashMovement.count({ where: { organizationId: alpha.organization.id } })).toBe(0);
    });
  });

  describe('con plan de pagos', () => {
    it('el ejemplo de referencia: la rebaja de $ 280.000 cambia la última cuota de $ 600.000 a $ 320.000 y la vencida sigue en $ 600.000', async () => {
      const id = await receivedPurchase();
      await pay(id, 1_000_000, daysFromToday(-12));
      const planned = await setPlan(id, weekly(daysFromToday(-5)));
      expect(amountsOf(planned.body)).toEqual([600_000, 600_000, 600_000, 600_000]);

      const res = await rebate(id, { amount: 280_000, reason: '2 pares dañados' });

      expect(res.status).toBe(201);
      expect(res.body.purchase).toMatchObject({
        balance: 2_120_000,
        overdue: 600_000,
        nextInstallment: { dueDate: daysFromToday(2), amount: 600_000 },
      });
      expect(amountsOf(res.body.purchase)).toEqual([600_000, 600_000, 600_000, 320_000]);
      expect(res.body.purchase.installments.map((row: { status: string }) => row.status)).toEqual([
        'OVERDUE',
        'UPCOMING',
        'UPCOMING',
        'UPCOMING',
      ]);
    });

    it('un plan definido después de la rebaja cubre solo el saldo que queda', async () => {
      const id = await receivedPurchase();
      await pay(id, 1_000_000, daysFromToday(-12));
      await rebated(id, 280_000);

      const res = await setPlan(id, weekly(daysFromToday(-5)));

      expect(amountsOf(res.body)).toEqual([600_000, 600_000, 600_000, 320_000]);
    });

    it('borrar la rebaja devuelve las cuotas de antes y editarla las recalcula', async () => {
      const id = await receivedPurchase();
      await pay(id, 1_000_000, daysFromToday(-12));
      await setPlan(id, weekly(daysFromToday(-5)));
      const discountId = await rebated(id, 280_000);

      const edited = await edit(id, discountId, { amount: 880_000 });
      const removed = await remove(id, discountId);

      expect(amountsOf(edited.body.purchase)).toEqual([600_000, 600_000, 320_000]);
      expect(amountsOf(removed.body)).toEqual([600_000, 600_000, 600_000, 600_000]);
      expect(removed.body).toMatchObject({ discounted: 0, balance: 2_400_000 });
    });

    it('un pago cubre las cuotas desde la más vieja y la rebaja no cubre ninguna', async () => {
      const id = await receivedPurchase(1_200_000);
      await setPlan(id, weekly(daysFromToday(-1)));
      await rebated(id, 100_000);

      await pay(id, 400_000);
      const res = await detail(id);

      expect(res.body).toMatchObject({ overdue: 200_000, balance: 700_000 });
      expect(res.body.installments.map((row: { pending: number }) => row.pending)).toEqual([200_000, 500_000]);
    });
  });

  describe('editar y borrar', () => {
    it('edita monto y motivo; el monto nuevo llega hasta el saldo más la propia rebaja', async () => {
      const id = await receivedPurchase(1_000_000);
      await pay(id, 600_000);
      const discountId = await rebated(id, 100_000);

      const over = await edit(id, discountId, { amount: 400_001 });
      const ok = await edit(id, discountId, { amount: 400_000, reason: '  Caja mojada ' });

      expect(over.status).toBe(422);
      expect(over.body.detail).toBe('La rebaja supera el saldo por pagar de la compra: $ 400.000');
      expect(ok.status).toBe(200);
      expect(ok.body.discount).toMatchObject({ amount: 400_000, reason: 'Caja mojada', discountDate: today });
      expect(ok.body.purchase).toMatchObject({ discounted: 400_000, balance: 0, paymentStatus: 'PAID' });
    });

    it.each([
      ['sin nada que cambiar', {}],
      ['un monto de cero', { amount: 0 }],
      ['un motivo en blanco', { reason: ' ' }],
      ['un campo que no existe', { discountDate: today }],
    ])('editar con %s responde 422', async (_case, body) => {
      const id = await receivedPurchase();
      const discountId = await rebated(id, 10_000);

      const res = await edit(id, discountId, body);

      expect(res.status).toBe(422);
      expect((await detail(id)).body.discounted).toBe(10_000);
    });

    it('borrar es lógico, el saldo vuelve de inmediato y repetirlo responde 404', async () => {
      const id = await receivedPurchase(1_000_000);
      const discountId = await rebated(id, 250_000);

      const res = await remove(id, discountId);
      const again = await remove(id, discountId);

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ id, discounted: 0, balance: 1_000_000, discounts: [] });
      expect(again.status).toBe(404);
      const row = await db.supplierDiscount.findUniqueOrThrow({ where: { id: discountId } });
      expect(row.isDeleted).toBe(true);
      expect(row.deletedAt).not.toBeNull();
    });

    it('una rebaja de otra compra, de otra organización, borrada o inexistente es 404', async () => {
      const id = await receivedPurchase();
      const other = await receivedPurchase();
      const discountId = await rebated(id, 10_000);
      const foreign = await receivedPurchase(1_000_000, betaBooks, betaOwner);
      const foreignDiscount = (await rebate(foreign, { amount: 5_000, reason: 'x' }, betaOwner)).body.discount.id as string;

      const results = [
        await edit(other, discountId, { amount: 5_000 }),
        await edit(id, randomUUID(), { amount: 5_000 }),
        await remove(other, discountId),
        await edit(foreign, foreignDiscount, { amount: 5_000 }),
        await edit(id, foreignDiscount, { amount: 5_000 }),
        await remove(id, foreignDiscount),
      ];

      expect(results.map((res) => res.status)).toEqual([404, 404, 404, 404, 404, 404]);
      expect((await detail(id)).body.discounted).toBe(10_000);
    });

    it('el administrador recibe 403 al editar y al borrar', async () => {
      const id = await receivedPurchase();
      const discountId = await rebated(id, 10_000);

      const results = [await edit(id, discountId, { amount: 5_000 }, admin), await remove(id, discountId, admin)];

      expect(results.map((res) => res.status)).toEqual([403, 403]);
      expect((await detail(id)).body.discounted).toBe(10_000);
    });

    it('un pago no puede pasar del saldo que dejan las rebajas, ni editarse más allá', async () => {
      const id = await receivedPurchase(1_000_000);
      await rebated(id, 300_000);
      const paymentId = await pay(id, 500_000);

      const over = await send('post', PAYMENTS, owner, {
        id,
        key: randomUUID(),
        body: { amount: 200_001, paymentDate: today, paymentMethodId: alphaBooks.transfer },
      });
      const editOver = await send('patch', PAYMENT, owner, { id, child: paymentId, body: { amount: 700_001 } });
      const editOk = await send('patch', PAYMENT, owner, { id, child: paymentId, body: { amount: 700_000 } });

      expect(over.status).toBe(422);
      expect(over.body.detail).toBe('El pago supera el saldo por pagar de la compra: $ 200.000');
      expect(editOver.status).toBe(422);
      expect(editOk.status).toBe(200);
      expect(editOk.body.purchase).toMatchObject({ paid: 700_000, discounted: 300_000, balance: 0 });
    });
  });

  describe('Bitácora', () => {
    it('cada cambio queda en la misma transacción, solo con lo que cambió', async () => {
      const id = await receivedPurchase();
      const discountId = await rebated(id, 280_000);
      await edit(id, discountId, { amount: 300_000 });
      await edit(id, discountId, { amount: 300_000 });
      await remove(id, discountId);

      const created = await auditOf('supplier_discount.created', discountId);
      const updated = await auditOf('supplier_discount.updated', discountId);
      const deleted = await auditOf('supplier_discount.deleted', discountId);

      expect(created).toHaveLength(1);
      expect(created[0]?.newValues).toMatchObject({ purchaseId: id, amount: 280_000, reason: '2 pares dañados', discountDate: today });
      expect(updated).toHaveLength(1);
      expect(updated[0]).toMatchObject({ oldValues: { amount: 280_000 }, newValues: { amount: 300_000 } });
      expect(deleted).toHaveLength(1);
      expect(deleted[0]?.oldValues).toMatchObject({ purchaseId: id, amount: 300_000, reason: '2 pares dañados' });
    });

    it('una rebaja modificada dice la compra, y en un saldo inicial dice Saldo inicial y su fecha', async () => {
      const id = await receivedPurchase();
      const discountId = await rebated(id, 280_000);
      await edit(id, discountId, { amount: 300_000 });
      const balanceId = await opened(450_000);
      const balanceDiscountId = await rebated(balanceId, 50_000);
      await edit(balanceId, balanceDiscountId, { amount: 70_000 });
      await remove(balanceId, balanceDiscountId);
      const { purchaseNumber } = await db.purchase.findUniqueOrThrow({ where: { id }, select: { purchaseNumber: true } });

      const list = await send('get', '/api/v1/audit-logs', owner, { query: { limit: 100 } });
      const descriptionOf = (entryId?: string) =>
        (list.body.data.find((row: { id: string }) => row.id === entryId)?.description as string).replace(/\s/g, ' ');
      const [purchaseEntry] = await auditOf('supplier_discount.updated', discountId);
      const [balanceEntry] = await auditOf('supplier_discount.updated', balanceDiscountId);
      const [balanceDeleted] = await auditOf('supplier_discount.deleted', balanceDiscountId);

      expect(descriptionOf(purchaseEntry?.id)).toBe(`${purchaseNumber} · monto $ 280.000 → $ 300.000`);
      expect(descriptionOf(balanceEntry?.id)).toBe(`Saldo inicial ${daysFromToday(-24)} · monto $ 50.000 → $ 70.000`);
      expect(descriptionOf(balanceDeleted?.id)).toBe(`Saldo inicial ${daysFromToday(-24)} por $ 70.000 · 2 pares dañados`);
    });

    it('un registro rechazado no deja nada en la Bitácora y el de una entrada enlaza a la compra', async () => {
      const id = await receivedPurchase(1_000_000);
      const discountId = await rebated(id, 10_000);
      const rejected = await rebate(id, { amount: 9_000_000, reason: 'x' });
      const [entry] = await auditOf('supplier_discount.created', discountId);

      const linked = await send('get', '/api/v1/audit-logs/{id}', owner, { id: entry?.id ?? '' });
      const list = await send('get', '/api/v1/audit-logs', owner, { query: { limit: 100 } });

      expect(rejected.status).toBe(422);
      expect(linked.body.link).toMatchObject({ type: 'purchase', id });
      expect(linked.body.description).toContain('10.000');
      expect(list.body.data.filter((row: { event: string }) => row.event === 'supplier_discount.created').length).toBeGreaterThan(0);
    });
  });

  describe('saldo inicial y Todavía la debo', () => {
    it('un saldo inicial con rebajas no se borra hasta borrar sus rebajas', async () => {
      const id = await opened();
      const discountId = await rebated(id, 50_000);

      const blocked = await send('delete', OPENING_BALANCE, owner, { id });
      await remove(id, discountId);
      const done = await send('delete', OPENING_BALANCE, owner, { id });

      expect(blocked.status).toBe(409);
      expect(blocked.body.detail).toBe('El saldo inicial tiene rebajas registradas. Para borrarlo, primero borra sus rebajas');
      expect(done.status).toBe(200);
    });

    it('un saldo inicial con pagos y rebajas dice primero lo de los pagos', async () => {
      const id = await opened();
      await rebated(id, 50_000);
      await pay(id, 10_000);

      const blocked = await send('delete', OPENING_BALANCE, owner, { id });

      expect(blocked.status).toBe(409);
      expect(blocked.body.detail).toBe('El saldo inicial tiene pagos registrados. Para borrarlo, primero borra sus pagos');
    });

    it('un saldo inicial no baja de lo ya pagado más lo ya rebajado', async () => {
      const id = await opened(450_000);
      await pay(id, 100_000);
      await rebated(id, 50_000);

      const below = await send('patch', OPENING_BALANCE, owner, { id, body: { amount: 149_999 } });
      const exact = await send('patch', OPENING_BALANCE, owner, { id, body: { amount: 150_000 } });

      expect(below.status).toBe(422);
      expect(below.body.detail).toBe('El saldo inicial no puede quedar por debajo de lo ya pagado y rebajado: $ 150.000');
      expect(exact.status).toBe(200);
      expect((await detail(id)).body).toMatchObject({ total: 150_000, balance: 0, paymentStatus: 'PAID' });
    });

    it('Todavía la debo no se deshace si la compra tiene rebajas', async () => {
      const id = await receivedPurchase(865_000);
      await db.purchase.update({ where: { id }, data: { paymentsTracked: false } });
      await send('post', STILL_OWED, owner, { id });
      const discountId = await rebated(id, 65_000);

      const blocked = await send('delete', STILL_OWED, owner, { id });
      await remove(id, discountId);
      const done = await send('delete', STILL_OWED, owner, { id });

      expect(blocked.status).toBe(409);
      expect(blocked.body.detail).toBe('La compra tiene rebajas registradas. Para deshacer la marca, primero borra sus rebajas');
      expect(done.status).toBe(200);
      expect(done.body).toMatchObject({ paymentStatus: 'NO_PAYMENT_DATA', stillOwed: false });
    });
  });

  describe('contrato', () => {
    it('@pos/api-client registra, corrige y borra una rebaja', async () => {
      const id = await receivedPurchase();
      const server = await listen(app);
      try {
        const api = createApiClient({ baseUrl: server.url, getCookie: () => owner });

        const created = await unwrap(
          api.POST('/api/v1/purchases/{id}/discounts', {
            params: { path: { id }, header: { 'Idempotency-Key': newIdempotencyKey() } },
            body: { amount: 280_000, reason: '2 pares dañados' },
          }),
        );
        const changed = await unwrap(
          api.PATCH('/api/v1/purchases/{id}/discounts/{discountId}', {
            params: { path: { id, discountId: created.discount.id } },
            body: { reason: 'Pares con la suela rota' },
          }),
        );
        const removed = await unwrap(
          api.DELETE('/api/v1/purchases/{id}/discounts/{discountId}', {
            params: { path: { id, discountId: created.discount.id } },
          }),
        );

        expect(created.purchase.discounted).toBe(280_000);
        expect(changed.discount.reason).toBe('Pares con la suela rota');
        expect(removed.discounts).toEqual([]);
      } finally {
        await server.close();
      }
    });
  });

  it('la tabla guarda cada rebaja con su compra y su proveedor, de la organización', async () => {
    const id = await receivedPurchase();
    const discountId = await rebated(id, 12_345.67);

    const row = await db.supplierDiscount.findUniqueOrThrow({ where: { id: discountId } });

    expect(row).toMatchObject({
      organizationId: alpha.organization.id,
      supplierId: alphaBooks.supplierId,
      purchaseId: id,
      reason: '2 pares dañados',
      createdById: alpha.owner.id,
    });
    expect(row.amount.toString()).toBe('12345.67');
    expect(row.discountDate.toISOString().slice(0, 10)).toBe(today);
  });
});
