import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Member, type Tenant } from '../test/fixtures.js';

const RECEIVABLE = '/api/v1/accounts-receivable';
const PREVIEW = `${RECEIVABLE}/customers/{id}/payment-allocation`;
const SPLIT = `${RECEIVABLE}/customers/{id}/payments`;
const NOW = new Date('2026-12-28T10:00:00-05:00');

interface Counter {
  cashier: Member;
  organizationId: string;
  storeId: string;
  sellerId: string;
  productId: string;
  cashId: string;
  transferId: string;
  creditId: string;
  shiftId: string;
}

interface Line {
  saleId: string;
  saleNumber: string;
  saleDate: string;
  dueDate: string | null;
  state: string;
  store: { id: string; name: string };
  balance: number;
  amount: number;
  remaining: number;
}

interface Marta {
  customerId: string;
  v1: string;
  v2: string;
  v3: string;
}

describe('cuentas por cobrar: repartir un abono entre las ventas de un cliente (#899)', { timeout: 60_000 }, () => {
  const app = createApp({ webUrl: 'https://pos.example.test' });
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let example: Tenant;
  let other: Tenant;
  let centro: Counter;
  let norte: Counter;
  let owner: Counter;
  let otherCentro: Counter;
  let contract: OpenApiDocument;
  const cookies = new Map<string, string>();

  const as = async (member: Member) => {
    const cached = cookies.get(member.email);
    if (cached) return cached;
    const cookie = await signIn(app, member.email);
    cookies.set(member.email, cookie);
    return cookie;
  };

  const newAdmin = async (tenant: Tenant, storeId: string, label: string) => {
    const member = await fixtures.createUser(label);
    await db.membership.create({ data: { userId: member.id, organizationId: tenant.organization.id, role: 'ADMIN', defaultStoreId: storeId } });
    return member;
  };

  const openShift = async (member: Member, organizationId: string, storeId: string, label: string) => {
    const caja = await db.cashRegister.create({ data: { organizationId, storeId, name: `Caja ${label}` } });
    const opened = await request(app)
      .post('/api/v1/shifts')
      .set('cookie', await as(member))
      .set('idempotency-key', randomUUID())
      .send({ cashRegisterId: caja.id, base: 100_000 });
    if (opened.status !== 201) throw new Error(`open ${opened.status}: ${opened.text}`);
    return opened.body.id as string;
  };

  const counterIn = async (tenant: Tenant, storeId: string, label: string, cashier?: Member): Promise<Counter> => {
    const organizationId = tenant.organization.id;
    const member = cashier ?? (await newAdmin(tenant, storeId, label));
    const shiftId = await openShift(member, organizationId, storeId, label);
    const product = await db.product.create({
      data: { organizationId, name: `Arroz ${label}`, costPrice: 1_000, salePrice: 10_000, currentStock: 100_000 },
    });
    const seller = await db.seller.create({ data: { organizationId, name: `Vendedora ${label}` } });
    const cash = await db.paymentMethod.create({ data: { organizationId, name: `Efectivo ${label}`, type: 'CASH' } });
    const transfer = await db.paymentMethod.create({ data: { organizationId, name: `Transferencia ${label}`, type: 'TRANSFER' } });
    const credit = await db.paymentMethod.create({ data: { organizationId, name: `Fiado ${label}`, type: 'CREDIT' } });
    return {
      cashier: member,
      organizationId,
      storeId,
      sellerId: seller.id,
      productId: product.id,
      cashId: cash.id,
      transferId: transfer.id,
      creditId: credit.id,
      shiftId,
    };
  };

  const sellOn = async (
    counter: Counter,
    { units, dueDate, customerId, day, hour = '10:00' }: { units: number; dueDate: string; customerId: string; day: string; hour?: string },
  ) => {
    const res = await request(app)
      .post('/api/v1/sales')
      .set('cookie', await as(counter.cashier))
      .set('idempotency-key', randomUUID())
      .send({
        sellerId: counter.sellerId,
        customerId,
        status: 'CREDIT',
        dueDate,
        saleDate: `${day}T${hour}:00-05:00`,
        items: [{ productId: counter.productId, quantity: units }],
        payments: [],
      });
    if (res.status !== 201) throw new Error(`sell ${res.status}: ${res.text}`);
    return res.body.id as string;
  };

  const marta = async (tenant: Tenant = example, at = { centro, norte }): Promise<Marta> => {
    const customerId = (
      await db.customer.create({
        data: { organizationId: tenant.organization.id, firstName: 'Marta', lastName: `Gómez ${randomUUID().slice(0, 6)}` },
      })
    ).id;
    const v1 = await sellOn(at.centro, { units: 18, dueDate: '2026-12-12', customerId, day: '2026-11-28' });
    const v2 = await sellOn(at.norte, { units: 12, dueDate: '2027-01-02', customerId, day: '2026-12-18' });
    const v3 = await sellOn(at.centro, { units: 5, dueDate: '2027-01-20', customerId, day: '2026-12-23' });
    await db.salePayment.create({
      data: { saleId: v1, paymentMethodId: at.centro.cashId, shiftId: at.centro.shiftId, amount: 100_000, paymentDate: new Date('2026-12-05T11:00:00-05:00') },
    });
    return { customerId, v1, v2, v3 };
  };

  const preview = async (member: Member, customerId: string, amount: number) => {
    const res = await request(app)
      .get(PREVIEW.replace('{id}', customerId))
      .query({ amount })
      .set('cookie', await as(member));
    assertMatchesContract(contract, res, 'get', PREVIEW);
    return res;
  };

  const allocationOf = (lines: Line[]) =>
    lines.filter((line) => line.amount > 0).map((line) => ({ saleId: line.saleId, amount: line.amount }));

  const split = async (
    member: Member,
    customerId: string,
    body: Record<string, unknown>,
    key: string | null = randomUUID(),
  ) => {
    let pending = request(app).post(SPLIT.replace('{id}', customerId)).set('cookie', await as(member));
    if (key) pending = pending.set('idempotency-key', key);
    const res = await pending.send(body);
    assertMatchesContract(contract, res, 'post', SPLIT);
    return res;
  };

  const collected = async (saleId: string) =>
    (await db.salePayment.findMany({ where: { saleId, isDeleted: false }, select: { amount: true } })).reduce(
      (sum, payment) => sum + Number(payment.amount),
      0,
    );

  const account = async (member: Member, customerId: string) => {
    const res = await request(app).get(`${RECEIVABLE}/customers/${customerId}`).set('cookie', await as(member));
    expect(res.status, res.text).toBe(200);
    return res.body as { summary: { balance: number; overdue: number; upcoming: { amount: number } } };
  };

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    contract = await readContract(app);
    example = await fixtures.createTenant('abono-repartido');
    other = await fixtures.createTenant('abono-repartido-otro');
    const norteStore = await db.store.create({
      data: { organizationId: example.organization.id, name: 'Norte', address: 'Calle 2', saleNumberPrefix: 'N' },
    });
    await db.store.update({ where: { id: example.store.id }, data: { name: 'Centro' } });
    centro = await counterIn(example, example.store.id, 'abono-centro', example.admin);
    norte = await counterIn(example, norteStore.id, 'abono-norte');
    owner = await counterIn(example, norteStore.id, 'abono-propietario', example.owner);
    otherCentro = await counterIn(other, other.store.id, 'abono-otro-centro', other.admin);
  }, 200_000);

  afterAll(async () => {
    vi.useRealTimers();
    await fixtures.cleanUp();
  });

  it('el ejemplo de #893: $150.000 al propietario quedan en $80.000 y $70.000, y Marta queda debiendo $100.000 sin nada vencido', async () => {
    const { customerId, v1, v2, v3 } = await marta();

    const seen = await preview(example.owner, customerId, 150_000);

    expect(seen.status, seen.text).toBe(200);
    expect(seen.body).toEqual({
      customerId,
      amount: 150_000,
      balance: 250_000,
      store: null,
      lines: [
        expect.objectContaining({ saleId: v1, dueDate: '2026-12-12', saleDate: '2026-11-28', state: 'OVERDUE', store: { id: centro.storeId, name: 'Centro' }, balance: 80_000, amount: 80_000, remaining: 0 }),
        expect.objectContaining({ saleId: v2, dueDate: '2027-01-02', state: 'UPCOMING', store: { id: norte.storeId, name: 'Norte' }, balance: 120_000, amount: 70_000, remaining: 50_000 }),
        expect.objectContaining({ saleId: v3, dueDate: '2027-01-20', state: 'LATER', balance: 50_000, amount: 0, remaining: 50_000 }),
      ],
    });

    const saved = await split(example.owner, customerId, {
      amount: 150_000,
      paymentMethodId: owner.cashId,
      notes: 'Abono de fin de mes',
      allocation: allocationOf(seen.body.lines as Line[]),
    });

    expect(saved.status, saved.text).toBe(201);
    expect(saved.body).toEqual({
      allocationId: expect.any(String),
      customerId,
      amount: 150_000,
      balance: 100_000,
      payments: [
        { id: expect.any(String), kind: 'SALE', saleId: v1, saleNumber: expect.any(String), openingBalanceId: null, amount: 80_000, remaining: 0 },
        { id: expect.any(String), kind: 'SALE', saleId: v2, saleNumber: expect.any(String), openingBalanceId: null, amount: 70_000, remaining: 50_000 },
      ],
    });
    const rows = await db.salePayment.findMany({
      where: { id: { in: (saved.body.payments as { id: string }[]).map((payment) => payment.id) } },
      select: { shiftId: true, notes: true, paymentMethodId: true },
    });
    expect(rows).toEqual([
      { shiftId: owner.shiftId, notes: 'Abono de fin de mes', paymentMethodId: owner.cashId },
      { shiftId: owner.shiftId, notes: 'Abono de fin de mes', paymentMethodId: owner.cashId },
    ]);
    expect((await db.sale.findUniqueOrThrow({ where: { id: v1 }, select: { status: true } })).status).toBe('PAID');
    expect([await collected(v1), await collected(v2), await collected(v3)]).toEqual([180_000, 70_000, 0]);
    expect((await account(example.owner, customerId)).summary).toMatchObject({ balance: 100_000, overdue: 0, upcoming: { amount: 50_000 } });
  });

  it('dos ventas del mismo día y vencimiento se pagan en el orden de la cuenta: la de la mañana primero', async () => {
    const customerId = (await db.customer.create({ data: { organizationId: example.organization.id, firstName: 'Rosa', lastName: 'Díaz' } })).id;
    const afternoon = await sellOn(centro, { units: 2, dueDate: '2026-12-20', customerId, day: '2026-12-10', hour: '16:00' });
    const morning = await sellOn(centro, { units: 2, dueDate: '2026-12-20', customerId, day: '2026-12-10', hour: '08:00' });

    const seen = await preview(example.owner, customerId, 30_000);
    const debts = (await account(example.owner, customerId)) as unknown as { debts: { saleId: string }[] };

    expect((seen.body.lines as Line[]).map((line) => [line.saleId, line.amount])).toEqual([
      [morning, 20_000],
      [afternoon, 10_000],
    ]);
    expect(debts.debts.map((debt) => debt.saleId)).toEqual([morning, afternoon]);
  });

  it('el administrador de Centro solo ve lo de su tienda: llega hasta $130.000 y nunca toca la venta de Norte', async () => {
    const { customerId, v1, v2, v3 } = await marta();

    const seen = await preview(example.admin, customerId, 150_000);
    const over = await split(example.admin, customerId, {
      amount: 150_000,
      paymentMethodId: centro.cashId,
      allocation: [{ saleId: v1, amount: 80_000 }, { saleId: v3, amount: 50_000 }, { saleId: v2, amount: 20_000 }],
    });
    const seenMax = await preview(example.admin, customerId, 130_000);
    const saved = await split(example.admin, customerId, {
      amount: 130_000,
      paymentMethodId: centro.cashId,
      allocation: allocationOf(seenMax.body.lines as Line[]),
    });

    expect(seen.status).toBe(200);
    expect(seen.body.balance).toBe(130_000);
    expect(seen.body.store).toEqual({ id: centro.storeId, name: 'Centro' });
    expect((seen.body.lines as Line[]).map((line) => [line.saleId, line.amount, line.remaining])).toEqual([
      [v1, 80_000, 0],
      [v3, 50_000, 0],
    ]);
    expect(over.status).toBe(422);
    expect(over.body.detail).toBe('El abono supera lo que debe el cliente: $ 130.000');
    expect(saved.status, saved.text).toBe(201);
    expect(saved.body.balance).toBe(0);
    expect([await collected(v1), await collected(v2), await collected(v3)]).toEqual([180_000, 0, 50_000]);
  });

  it('si el reparto cambió mientras tanto no guarda nada, responde 409 y la vista previa trae el reparto nuevo', async () => {
    const { customerId, v1, v2 } = await marta();
    const before = await preview(example.owner, customerId, 150_000);
    const meanwhile = await request(app)
      .post(`/api/v1/sales/${v1}/payments`)
      .set('cookie', await as(example.admin))
      .set('idempotency-key', randomUUID())
      .send({ paymentMethodId: centro.cashId, amount: 30_000 });
    expect(meanwhile.status, meanwhile.text).toBe(201);

    const stale = await split(example.owner, customerId, {
      amount: 150_000,
      paymentMethodId: owner.cashId,
      allocation: allocationOf(before.body.lines as Line[]),
    });
    const after = await preview(example.owner, customerId, 150_000);

    expect(stale.status).toBe(409);
    expect(stale.body.detail).toBe(
      'El reparto cambió: alguien registró otro abono mientras tanto. No se guardó nada: revisa cómo queda y confirma',
    );
    expect([await collected(v1), await collected(v2)]).toEqual([130_000, 0]);
    expect((after.body.lines as Line[]).map((line) => [line.saleId, line.amount])).toEqual([
      [v1, 50_000],
      [v2, 100_000],
      [expect.any(String), 0],
    ]);
  });

  it('dos abonos repartidos a la vez se esperan: uno entra y el otro no guarda nada', async () => {
    const { customerId, v1, v2, v3 } = await marta();
    const seen = await preview(example.owner, customerId, 100_000);
    const body = { amount: 100_000, paymentMethodId: owner.transferId, allocation: allocationOf(seen.body.lines as Line[]) };

    const results = await Promise.all([split(example.owner, customerId, body), split(example.owner, customerId, body)]);

    expect(results.map((res) => res.status).sort()).toEqual([201, 409]);
    expect([await collected(v1), await collected(v2), await collected(v3)]).toEqual([180_000, 20_000, 0]);
  });

  it('reintentar con la misma Idempotency-Key no cobra dos veces, y sin la clave no guarda nada', async () => {
    const { customerId, v1, v2 } = await marta();
    const seen = await preview(example.owner, customerId, 150_000);
    const body = { amount: 150_000, paymentMethodId: owner.cashId, allocation: allocationOf(seen.body.lines as Line[]) };
    const key = randomUUID();

    const noKey = await split(example.owner, customerId, body, null);
    const firstTry = await split(example.owner, customerId, body, key);
    const retry = await split(example.owner, customerId, body, key);

    expect(noKey.status).toBe(422);
    expect([firstTry.status, retry.status]).toEqual([201, 201]);
    expect(retry.body).toEqual(firstTry.body);
    expect([await collected(v1), await collected(v2)]).toEqual([180_000, 70_000]);
  });

  it('la misma Idempotency-Key con otro cuerpo se rechaza sin cobrar nada más', async () => {
    const { customerId, v1, v2 } = await marta();
    const key = randomUUID();
    const first = await split(example.owner, customerId, { amount: 80_000, paymentMethodId: owner.cashId, allocation: [{ saleId: v1, amount: 80_000 }] }, key);
    const other = await split(example.owner, customerId, { amount: 100_000, paymentMethodId: owner.cashId, allocation: [{ saleId: v2, amount: 100_000 }] }, key);

    expect(first.status).toBe(201);
    expect(other.status).toBe(422);
    expect(other.body.detail).toBe('Esta Idempotency-Key ya se usó con otra petición');
    expect([await collected(v1), await collected(v2)]).toEqual([180_000, 0]);
  });

  it('un abono repartido a la vez que un abono normal a la misma venta nunca cobra de más', async () => {
    const { customerId, v1, v2 } = await marta();
    const seen = await preview(example.owner, customerId, 100_000);

    const [splitRes, single] = await Promise.all([
      split(example.owner, customerId, { amount: 100_000, paymentMethodId: owner.cashId, allocation: allocationOf(seen.body.lines as Line[]) }),
      request(app)
        .post(`/api/v1/sales/${v1}/payments`)
        .set('cookie', await as(example.admin))
        .set('idempotency-key', randomUUID())
        .send({ paymentMethodId: centro.cashId, amount: 30_000 }),
    ]);

    const outcome = [splitRes.status, single.status];
    expect([[201, 422], [409, 201]]).toContainEqual(outcome);
    const v1Paid = await collected(v1);
    expect(v1Paid).toBeLessThanOrEqual(180_000);
    expect([v1Paid, await collected(v2)]).toEqual(outcome[0] === 201 ? [180_000, 20_000] : [130_000, 0]);
  });

  it('un abono repartido a la vez que la anulación de una de sus ventas: o entra antes, o no guarda nada', async () => {
    const { customerId, v1, v2 } = await marta();
    const seen = await preview(example.owner, customerId, 150_000);

    const [splitRes, cancelled] = await Promise.all([
      split(example.owner, customerId, { amount: 150_000, paymentMethodId: owner.cashId, allocation: allocationOf(seen.body.lines as Line[]) }),
      request(app)
        .post(`/api/v1/sales/${v2}/cancel`)
        .set('cookie', await as(norte.cashier))
        .set('idempotency-key', randomUUID())
        .send({ reason: 'Venta equivocada' }),
    ]);

    expect(cancelled.status, cancelled.text).toBe(200);
    expect([201, 422]).toContain(splitRes.status);
    if (splitRes.status === 422) expect(splitRes.body.detail).toBe('El abono supera lo que debe el cliente: $ 130.000');
    const status = (await db.sale.findUniqueOrThrow({ where: { id: v2 }, select: { status: true } })).status;
    expect(status).toBe('CANCELLED');
    expect([await collected(v1), await collected(v2)]).toEqual(splitRes.status === 201 ? [180_000, 70_000] : [100_000, 0]);
  });

  it('exige un turno abierto propio que no esté en cierre y no acepta el medio Crédito', async () => {
    const { customerId, v1, v2, v3 } = await marta();
    const seen = await preview(example.admin, customerId, 50_000);
    const allocation = allocationOf(seen.body.lines as Line[]);
    const withoutShift = await newAdmin(example, centro.storeId, 'abono-sin-turno');
    const closing = await newAdmin(example, centro.storeId, 'abono-en-cierre');
    const closingShift = await openShift(closing, example.organization.id, centro.storeId, 'abono-en-cierre');
    const counted = await request(app)
      .post(`/api/v1/shifts/${closingShift}/count`)
      .set('cookie', await as(closing))
      .set('idempotency-key', randomUUID())
      .send({ countedCash: 100_000 });
    expect(counted.status, counted.text).toBe(200);

    const noShift = await split(withoutShift, customerId, { amount: 50_000, paymentMethodId: centro.cashId, allocation });
    const inClosing = await split(closing, customerId, { amount: 50_000, paymentMethodId: centro.cashId, allocation });
    const onCredit = await split(example.admin, customerId, { amount: 50_000, paymentMethodId: centro.creditId, allocation });
    const mismatch = await split(example.admin, customerId, { amount: 60_000, paymentMethodId: centro.cashId, allocation });

    expect([noShift.status, inClosing.status, onCredit.status, mismatch.status]).toEqual([409, 409, 422, 422]);
    expect(noShift.body.detail).toBe('Un abono en efectivo exige un turno abierto. Abre un turno para registrarlo');
    expect(inClosing.body.detail).toBe('Este turno está en cierre');
    expect(onCredit.body.detail).toBe('El medio de pago Crédito ya no se usa: elige con qué pagó el cliente');
    expect(mismatch.body.detail).toBe('El reparto no suma el monto del abono');
    expect([await collected(v1), await collected(v2), await collected(v3)]).toEqual([100_000, 0, 0]);
  });

  it('cada parte queda en la Bitácora con el mismo reparto y se corrige o se borra por separado', async () => {
    const { customerId, v1, v2 } = await marta();
    const seen = await preview(example.owner, customerId, 150_000);
    const saved = await split(example.owner, customerId, {
      amount: 150_000,
      paymentMethodId: owner.cashId,
      allocation: allocationOf(seen.body.lines as Line[]),
    });
    const [toV1, toV2] = saved.body.payments as [{ id: string }, { id: string }];

    const logs = await db.auditLog.findMany({
      where: { organizationId: example.organization.id, targetId: { in: [toV1.id, toV2.id] }, metadata: { path: ['event'], equals: 'sale_payment.created' } },
      orderBy: { createdAt: 'asc' },
    });
    const edited = await request(app)
      .patch(`/api/v1/sales/${v2}/payments/${toV2.id}`)
      .set('cookie', await as(example.owner))
      .set('idempotency-key', randomUUID())
      .send({ amount: 60_000 });
    const removed = await request(app)
      .delete(`/api/v1/sales/${v1}/payments/${toV1.id}`)
      .set('cookie', await as(example.owner))
      .set('idempotency-key', randomUUID());

    expect(logs).toHaveLength(2);
    expect(logs.map((log) => (log.newValues as { allocationId?: string; saleId?: string }).allocationId)).toEqual([
      saved.body.allocationId,
      saved.body.allocationId,
    ]);
    expect(logs.map((log) => log.storeId).sort()).toEqual([centro.storeId, norte.storeId].sort());
    expect([edited.status, removed.status]).toEqual([200, 200]);
    expect((await db.sale.findUniqueOrThrow({ where: { id: v1 }, select: { status: true } })).status).toBe('PENDING');
    expect([await collected(v1), await collected(v2)]).toEqual([100_000, 60_000]);
  });

  it('la cuenta del cliente dice con qué reparto se hizo cada abono: el del reparto lo trae, los demás null (#939)', async () => {
    const { customerId, v2 } = await marta();
    const seen = await preview(example.owner, customerId, 150_000);
    const saved = await split(example.owner, customerId, {
      amount: 150_000,
      paymentMethodId: owner.cashId,
      allocation: allocationOf(seen.body.lines as Line[]),
    });
    const single = await split(example.owner, customerId, {
      amount: 10_000,
      paymentMethodId: owner.cashId,
      allocation: [{ saleId: v2, amount: 10_000 }],
    });

    const res = await request(app).get(`${RECEIVABLE}/customers/${customerId}`).set('cookie', await as(example.owner));

    expect(res.status, res.text).toBe(200);
    assertMatchesContract(contract, res, 'get', `${RECEIVABLE}/customers/{id}`);
    expect(typeof saved.body.allocationId).toBe('string');
    expect(single.body.allocationId).toBeNull();
    const byAmount = (res.body.payments as { amount: number; allocationId: string | null; sale: { saleNumber: string } | null }[])
      .map((payment) => [payment.amount, payment.allocationId])
      .sort((a, b) => Number(a[0]) - Number(b[0]));
    expect(byAmount).toEqual([
      [10_000, null],
      [70_000, saved.body.allocationId],
      [80_000, saved.body.allocationId],
      [100_000, null],
    ]);
  });

  it('un reparto que incluye un saldo inicial también deja allocationId en la venta y en el saldo (#939)', async () => {
    const { customerId, v1 } = await marta();
    const opening = await db.customerOpeningBalance.create({
      data: {
        organizationId: example.organization.id,
        customerId,
        storeId: centro.storeId,
        amount: 40_000,
        dueDate: new Date('2026-12-01T00:00:00Z'),
        createdById: example.owner.id,
      },
    });
    const seen = await preview(example.owner, customerId, 100_000);
    const lines = (seen.body.lines as { saleId: string | null; openingBalanceId: string | null; amount: number }[]).filter((line) => line.amount > 0);
    expect(lines.map((line) => [line.openingBalanceId, line.saleId, line.amount])).toEqual([
      [opening.id, null, 40_000],
      [null, v1, 60_000],
    ]);

    const saved = await split(example.owner, customerId, {
      amount: 100_000,
      paymentMethodId: owner.cashId,
      allocation: lines.map((line) => (line.openingBalanceId ? { openingBalanceId: line.openingBalanceId, amount: line.amount } : { saleId: line.saleId, amount: line.amount })),
    });
    const res = await request(app).get(`${RECEIVABLE}/customers/${customerId}`).set('cookie', await as(example.owner));

    expect(saved.status, saved.text).toBe(201);
    expect(typeof saved.body.allocationId).toBe('string');
    expect(res.status, res.text).toBe(200);
    const mine = (res.body.payments as { amount: number; allocationId: string | null; openingBalance: { id: string } | null; sale: { id: string } | null }[])
      .filter((payment) => payment.allocationId === saved.body.allocationId)
      .map((payment) => [payment.amount, payment.openingBalance?.id ?? null, payment.sale?.id ?? null])
      .sort((a, b) => Number(a[0]) - Number(b[0]));
    expect(mine).toEqual([
      [40_000, opening.id, null],
      [60_000, null, v1],
    ]);
  });

  it('a un cliente desactivado se le sigue recibiendo, y uno que no debe nada no admite abono', async () => {
    const { customerId, v3 } = await marta();
    await db.customer.update({ where: { id: customerId }, data: { isActive: false } });
    const settled = (await db.customer.create({ data: { organizationId: example.organization.id, firstName: 'Nadie', lastName: 'Debe' } })).id;

    const seen = await preview(example.owner, customerId, 250_000);
    const saved = await split(example.owner, customerId, {
      amount: 250_000,
      paymentMethodId: owner.transferId,
      allocation: allocationOf(seen.body.lines as Line[]),
    });
    const nothing = await preview(example.owner, settled, 1_000);
    const nothingSaved = await split(example.owner, settled, { amount: 1_000, paymentMethodId: owner.cashId, allocation: [{ saleId: v3, amount: 1_000 }] });

    expect(saved.status, saved.text).toBe(201);
    expect(saved.body.balance).toBe(0);
    expect(nothing.status).toBe(200);
    expect(nothing.body).toMatchObject({ balance: 0, lines: [] });
    expect(nothingSaved.status).toBe(422);
    expect(nothingSaved.body.detail).toBe('Este cliente no debe nada');
  });

  it('«Sin cliente» no admite abono repartido y un cliente de otra organización no existe', async () => {
    const theirs = await marta(other, { centro: otherCentro, norte: otherCentro });

    const withoutCustomer = await request(app)
      .post(`${RECEIVABLE}/without-customer/payments`)
      .set('cookie', await as(example.owner))
      .set('idempotency-key', randomUUID())
      .send({ amount: 1_000, paymentMethodId: owner.cashId, allocation: [] });
    const foreignPreview = await preview(example.owner, theirs.customerId, 1_000);
    const foreignSplit = await split(example.owner, theirs.customerId, {
      amount: 1_000,
      paymentMethodId: owner.cashId,
      allocation: [{ saleId: theirs.v1, amount: 1_000 }],
    });

    expect(withoutCustomer.status).toBe(404);
    expect([foreignPreview.status, foreignSplit.status]).toEqual([404, 404]);
    expect(foreignSplit.body.detail).toBe('No existe ese cliente');
    expect(await collected(theirs.v1)).toBe(100_000);
  });
});
