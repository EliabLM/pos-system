import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApiClient, unwrap } from '@pos/api-client';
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
const PLAN = '/api/v1/purchases/{id}/payment-plan';

interface Books {
  supplierId: string;
  shoes: string;
  transfer: string;
}

describe('plan de pagos de una compra por HTTP', () => {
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
    { id = '', body, key = null, query }: { id?: string; body?: object; key?: string | null; query?: object } = {},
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
    return {
      supplierId: (await db.supplier.create({ data: { organizationId, name: 'Distribuidora La Sabana' } })).id,
      shoes: (
        await db.product.create({
          data: { organizationId, name: 'Botas de cuero', costPrice: 100_000, salePrice: 250_000, currentStock: 0 },
        })
      ).id,
      transfer: (await db.paymentMethod.create({ data: { organizationId, name: 'Transferencia', type: 'TRANSFER' } })).id,
    };
  };

  const createPurchase = async (total = 3_400_000, books = alphaBooks, cookie = owner) => {
    const res = await send('post', PURCHASES, cookie, {
      key: randomUUID(),
      body: { supplierId: books.supplierId, items: [{ productId: books.shoes, quantity: 1, unitCost: total }] },
    });
    if (res.status !== 201) throw new Error(`create ${res.status}: ${res.text}`);
    return res.body.id as string;
  };
  const receivedPurchase = async (total = 3_400_000, books = alphaBooks, cookie = owner) => {
    const id = await createPurchase(total, books, cookie);
    const res = await send('post', RECEIVE, cookie, { id, key: randomUUID() });
    if (res.status !== 200) throw new Error(`receive ${res.status}: ${res.text}`);
    return id;
  };
  const pay = async (id: string, amount: number, paymentDate = today, books = alphaBooks, cookie = owner) => {
    const res = await send('post', PAYMENTS, cookie, {
      id,
      key: randomUUID(),
      body: { amount, paymentDate, paymentMethodId: books.transfer },
    });
    if (res.status !== 201) throw new Error(`pay ${res.status}: ${res.text}`);
  };
  const setPlan = (id: string, body: object, cookie = owner) => send('post', PLAN, cookie, { id, body });
  const removePlan = (id: string, cookie = owner) => send('delete', PLAN, cookie, { id });
  const detail = (id: string, cookie = owner) => send('get', PURCHASE, cookie, { id });
  const weekly = (firstDate: string, installmentAmount = 600_000) => ({ frequency: 'WEEKLY', installmentAmount, firstDate });
  const planEntries = (id: string) =>
    db.auditLog.findMany({
      where: { organizationId: alpha.organization.id, targetType: 'purchase', targetId: id, metadata: { path: ['event'], string_starts_with: 'payment_plan.' } },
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

  it.each([
    ['el plan antes de anotar las cuotas', 'planFirst'],
    ['el plan después de anotar todos los pagos', 'paymentsFirst'],
  ])('el ejemplo de referencia con %s: debe $ 600.000, nada vencido y la próxima cuota en 4 días', async (_, order) => {
    const id = await receivedPurchase();
    await pay(id, 1_000_000, daysFromToday(-24));
    const payInstallments = async () => {
      for (const day of [-17, -10, -3]) await pay(id, 600_000, daysFromToday(day));
    };

    if (order === 'paymentsFirst') await payInstallments();
    const planned = await setPlan(id, weekly(daysFromToday(-17)));
    if (order === 'planFirst') await payInstallments();
    const res = await detail(id);

    expect(planned.status).toBe(200);
    expect(planned.body).toMatchObject({ plan: weekly(daysFromToday(-17)) });
    expect(res.body).toMatchObject({
      paid: 2_800_000,
      balance: 600_000,
      paymentStatus: 'OWING',
      overdue: 0,
      nextInstallment: { dueDate: daysFromToday(4), amount: 600_000 },
      plan: { frequency: 'WEEKLY', installmentAmount: 600_000, firstDate: daysFromToday(-17) },
    });
    expect(res.body.installments).toEqual([
      { number: 1, dueDate: daysFromToday(-17), amount: 600_000, pending: 0, status: 'PAID' },
      { number: 2, dueDate: daysFromToday(-10), amount: 600_000, pending: 0, status: 'PAID' },
      { number: 3, dueDate: daysFromToday(-3), amount: 600_000, pending: 0, status: 'PAID' },
      { number: 4, dueDate: daysFromToday(4), amount: 600_000, pending: 600_000, status: 'UPCOMING' },
    ]);
  });

  it('el plan cubre el saldo de hoy y la última cuota es lo que reste', async () => {
    const id = await receivedPurchase();
    await pay(id, 1_280_000);

    const res = await setPlan(id, weekly(daysFromToday(1)));

    expect(res.body.installments.map((row: { amount: number }) => row.amount)).toEqual([600_000, 600_000, 600_000, 320_000]);
  });

  it('con cuotas de $ 600.000, pagar $ 400.000 deja $ 200.000 vencidos y pagar $ 800.000 adelanta $ 200.000 de la siguiente', async () => {
    const short = await receivedPurchase(1_200_000);
    const ahead = await receivedPurchase(1_200_000);
    await setPlan(short, weekly(daysFromToday(-1)));
    await setPlan(ahead, weekly(daysFromToday(-1)));

    await pay(short, 400_000);
    await pay(ahead, 800_000);

    expect((await detail(short)).body).toMatchObject({
      overdue: 200_000,
      installments: [{ pending: 200_000, status: 'OVERDUE' }, { pending: 600_000, status: 'UPCOMING' }],
    });
    expect((await detail(ahead)).body).toMatchObject({
      overdue: 0,
      installments: [{ pending: 0, status: 'PAID' }, { pending: 400_000, status: 'UPCOMING' }],
      nextInstallment: { dueDate: daysFromToday(6), amount: 400_000 },
    });
  });

  it('la cuota de hoy no está vencida: vence al terminar su día', async () => {
    const id = await receivedPurchase(1_200_000);

    const res = await setPlan(id, weekly(today));

    expect(res.body).toMatchObject({ overdue: 0, installments: [{ status: 'UPCOMING' }, { status: 'UPCOMING' }] });
  });

  it('una sola vez es todo el saldo en una fecha, sin valor de cuota', async () => {
    const id = await receivedPurchase(2_120_000);

    const res = await setPlan(id, { frequency: 'ONCE', firstDate: daysFromToday(22) });

    expect(res.status).toBe(200);
    expect(res.body.plan).toEqual({
      frequency: 'ONCE',
      installmentAmount: null,
      firstDate: daysFromToday(22),
    });
    expect(res.body.installments).toEqual([
      { number: 1, dueDate: daysFromToday(22), amount: 2_120_000, pending: 2_120_000, status: 'UPCOMING' },
    ]);
  });

  it('una cuota de miles de millones con centavos se acepta exacta', async () => {
    const id = await receivedPurchase(9_500_000_000);

    const res = await setPlan(id, weekly(daysFromToday(1), 9_000_000_000.12));

    expect(res.status).toBe(200);
    expect(res.body.installments.map((row: { amount: number }) => row.amount)).toEqual([9_000_000_000.12, 499_999_999.88]);
  });

  it('quincenal son 15 días', async () => {
    const id = await receivedPurchase(1_500_000);

    const res = await setPlan(id, { frequency: 'BIWEEKLY', installmentAmount: 500_000, firstDate: today });

    expect(res.body.installments.map((row: { dueDate: string }) => row.dueDate)).toEqual([
      today,
      daysFromToday(15),
      daysFromToday(30),
    ]);
  });

  it('cambiar el plan reparte lo que quedó tras los pagos anteriores a su primera fecha; quitarlo deja la compra sin plan, que nunca sale vencida', async () => {
    const id = await receivedPurchase(1_200_000);
    await setPlan(id, weekly(daysFromToday(-14)));
    await pay(id, 200_000);

    const changed = await setPlan(id, { frequency: 'MONTHLY', installmentAmount: 500_000, firstDate: daysFromToday(1) });
    const removed = await removePlan(id);

    expect(changed.body).toMatchObject({ balance: 1_000_000, overdue: 0 });
    expect(changed.body.installments.map((row: { amount: number }) => row.amount)).toEqual([500_000, 500_000]);
    expect(removed.status).toBe(200);
    expect(removed.body).toMatchObject({ balance: 1_000_000, overdue: 0, plan: null, installments: [], nextInstallment: null });
  });

  it('guardar el mismo plan otra vez no cambia nada ni escribe en la Bitácora', async () => {
    const id = await receivedPurchase();
    await pay(id, 1_000_000, daysFromToday(-24));
    await setPlan(id, weekly(daysFromToday(-17)));
    for (const day of [-17, -10, -3]) await pay(id, 600_000, daysFromToday(day));
    const before = await detail(id);

    const again = await setPlan(id, weekly(daysFromToday(-17)));

    expect(again.status).toBe(200);
    expect(again.body).toEqual(before.body);
    expect(again.body).toMatchObject({ overdue: 0, nextInstallment: { dueDate: daysFromToday(4) } });
    expect((await planEntries(id)).map((entry) => (entry.metadata as { event: string }).event)).toEqual(['payment_plan.created']);
  });

  it('crear, cambiar y quitar el plan quedan en la Bitácora con lo que cambió', async () => {
    const id = await receivedPurchase(1_200_000);
    const { purchaseNumber } = await db.purchase.findUniqueOrThrow({ where: { id } });

    await setPlan(id, weekly(daysFromToday(3)));
    await setPlan(id, weekly(daysFromToday(3), 400_000));
    await removePlan(id);
    await removePlan(id);

    const rows = await planEntries(id);
    expect(rows.map((row) => [row.metadata, row.action])).toEqual([
      [{ event: 'payment_plan.created', channel: 'APP' }, 'CREATE'],
      [{ event: 'payment_plan.updated', channel: 'APP' }, 'UPDATE'],
      [{ event: 'payment_plan.removed', channel: 'APP' }, 'DELETE'],
    ]);
    expect(rows[0]?.newValues).toMatchObject({
      purchaseNumber,
      frequency: 'WEEKLY',
      installmentAmount: 600_000,
      firstDate: daysFromToday(3),
    });
    expect(rows[1]).toMatchObject({ oldValues: { installmentAmount: 600_000 }, newValues: { installmentAmount: 400_000 } });
    expect(rows[2]?.oldValues).toMatchObject({ frequency: 'WEEKLY', installmentAmount: 400_000 });
    const audit = await send('get', '/api/v1/audit-logs', owner, { query: { theme: 'PURCHASES' } });
    const labels = audit.body.data
      .filter((row: { id: string }) => rows.some((entry) => entry.id === row.id))
      .map((row: { eventLabel: string; description: string }) => [row.eventLabel, row.description.replace(/\s/g, ' ')]);
    expect(labels).toEqual([
      ['Plan de pagos quitado', `${purchaseNumber}`],
      ['Plan de pagos cambiado', `${purchaseNumber} · Semanal de $ 400.000 desde el ${daysFromToday(3)}`],
      ['Plan de pagos definido', `${purchaseNumber} · Semanal de $ 600.000 desde el ${daysFromToday(3)}`],
    ]);
  });

  describe('rechazos', () => {
    it('sin valor de cuota, con cuota de 0 o fecha inválida es 422', async () => {
      const id = await receivedPurchase(1_200_000);

      const results = [
        await setPlan(id, { frequency: 'WEEKLY', firstDate: today }),
        await setPlan(id, weekly(today, 0)),
        await setPlan(id, weekly('2027-02-30')),
        await setPlan(id, { frequency: 'DAILY', installmentAmount: 1, firstDate: today }),
      ];

      expect(results.map((res) => res.status)).toEqual([422, 422, 422, 422]);
      expect((await detail(id)).body.plan).toBeNull();
    });

    it('más de 120 cuotas es 422 y pide subir el valor de la cuota', async () => {
      const id = await receivedPurchase(1_210_000);

      const res = await setPlan(id, weekly(today, 10_000));

      expect(res.status).toBe(422);
      expect(res.body.detail).toBe('El plan no puede tener más de 120 cuotas: sube el valor de la cuota');
    });

    it('una compra pendiente, cancelada, pagada o sin datos de pago no admite plan: 409', async () => {
      const pending = await createPurchase();
      const cancelled = await createPurchase();
      await send('post', CANCEL, owner, { id: cancelled, body: { reason: 'Pedido duplicado' } });
      const paid = await receivedPurchase(500_000);
      await pay(paid, 500_000);
      const untracked = await receivedPurchase(500_000);
      await db.purchase.update({ where: { id: untracked }, data: { paymentsTracked: false } });

      const results = await Promise.all([pending, cancelled, paid, untracked].map((id) => setPlan(id, weekly(today))));

      expect(results.map((res) => [res.status, res.body.detail])).toEqual([
        [409, 'Una compra pendiente todavía no se debe: define el plan al recibirla'],
        [409, 'Una compra cancelada no tiene plan de pagos'],
        [409, 'La compra ya está pagada: no tiene saldo para un plan'],
        [409, 'Esta compra no tiene datos de pago: no admite un plan'],
      ]);
    });

    it('una compra de otra organización es 404 y no cambia', async () => {
      const id = await receivedPurchase(1_000_000, betaBooks, betaOwner);

      const results = [await setPlan(id, weekly(today)), await removePlan(id)];

      expect(results.map((res) => res.status)).toEqual([404, 404]);
      expect((await detail(id, betaOwner)).body.plan).toBeNull();
    });

    it('el administrador recibe 403 al crear y al quitar el plan, y nada cambia', async () => {
      const id = await receivedPurchase(1_200_000);
      await setPlan(id, weekly(today));

      const results = [await setPlan(id, weekly(today, 100_000), admin), await removePlan(id, admin)];

      expect(results.map((res) => res.status)).toEqual([403, 403]);
      expect((await detail(id)).body.plan).toMatchObject({ installmentAmount: 600_000 });
    });
  });

  describe('GET /purchases', () => {
    it('cada compra trae lo vencido y el filtro overdue trae solo las vencidas', async () => {
      const overdue = await receivedPurchase(700_000);
      const upcoming = await receivedPurchase(700_000);
      const withoutPlan = await receivedPurchase(700_000);
      await setPlan(overdue, weekly(daysFromToday(-2), 300_000));
      await setPlan(upcoming, weekly(daysFromToday(2), 300_000));

      const all = await send('get', PURCHASES, owner, { query: { limit: 100 } });
      const onlyOverdue = await send('get', PURCHASES, owner, { query: { overdue: 'true', limit: 100 } });

      const overdueOf = (id: string) => all.body.data.find((row: { id: string }) => row.id === id)?.overdue;
      expect([overdueOf(overdue), overdueOf(upcoming), overdueOf(withoutPlan)]).toEqual([300_000, 0, 0]);
      const shown = onlyOverdue.body.data.map((row: { id: string }) => row.id);
      expect(shown).toContain(overdue);
      expect(shown).not.toContain(upcoming);
      expect(shown).not.toContain(withoutPlan);
    });
  });

  it('@pos/api-client define el plan y lo quita', async () => {
    const id = await receivedPurchase(1_200_000, betaBooks, betaOwner);
    const server = await listen(app);
    try {
      const api = createApiClient({ baseUrl: server.url, getCookie: () => betaOwner });

      const planned = await unwrap(
        api.POST('/api/v1/purchases/{id}/payment-plan', {
          params: { path: { id } },
          body: { frequency: 'WEEKLY', installmentAmount: 600_000, firstDate: today },
        }),
      );
      const removed = await unwrap(api.DELETE('/api/v1/purchases/{id}/payment-plan', { params: { path: { id } } }));

      expect(planned.installments).toHaveLength(2);
      expect(removed.plan).toBeNull();
    } finally {
      await server.close();
    }
  });
});
