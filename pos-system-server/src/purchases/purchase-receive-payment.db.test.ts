import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { addDaysToBusinessDay, businessDayKey } from '@pos/core/business-day';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import type { HttpMethod } from '../contract/route.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Tenant } from '../test/fixtures.js';

const PURCHASES = '/api/v1/purchases';
const PURCHASE = '/api/v1/purchases/{id}';
const RECEIVE = '/api/v1/purchases/{id}/receive';
const PAYMENTS = '/api/v1/purchases/{id}/payments';

interface Books {
  supplierId: string;
  boots: string;
  cash: string;
  transfer: string;
  credit: string;
  retired: string;
}

describe('recibir una compra diciendo cómo se paga, por HTTP', () => {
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
    { id = '', body, key = null }: { id?: string; body?: object; key?: string | null } = {},
  ) => {
    let pending = request(app)[method](path.replace('{id}', id)).set('cookie', cookie);
    if (key) pending = pending.set('idempotency-key', key);
    const res = await (body ? pending.send(body) : pending);
    assertMatchesContract(contract, res, method, path);
    return res;
  };

  const booksFor = async (tenant: Tenant): Promise<Books> => {
    const organizationId = tenant.organization.id;
    const method = async (name: string, type: 'CASH' | 'TRANSFER' | 'CREDIT', isActive = true) =>
      (await db.paymentMethod.create({ data: { organizationId, name, type, isActive } })).id;
    return {
      supplierId: (await db.supplier.create({ data: { organizationId, name: 'Distribuidora La Sabana' } })).id,
      boots: (
        await db.product.create({
          data: { organizationId, name: 'Aceite vegetal 1 L', costPrice: 9_000, salePrice: 12_000, currentStock: 0 },
        })
      ).id,
      cash: await method('Efectivo', 'CASH'),
      transfer: await method('Transferencia', 'TRANSFER'),
      credit: await method('Crédito', 'CREDIT'),
      retired: await method('Cheque viejo', 'TRANSFER', false),
    };
  };

  const productOf = new Map<string, string>();
  const createPurchase = async (unitCost = 255_600, books = alphaBooks, cookie = owner) => {
    const tenant = books === alphaBooks ? alpha : beta;
    const product = await db.product.create({
      data: { organizationId: tenant.organization.id, name: `Atún ${randomUUID()}`, costPrice: 100, salePrice: 250, currentStock: 10 },
    });
    const res = await send('post', PURCHASES, cookie, {
      key: randomUUID(),
      body: { supplierId: books.supplierId, items: [{ productId: product.id, quantity: 2, unitCost }] },
    });
    if (res.status !== 201) throw new Error(`create ${res.status}: ${res.text}`);
    productOf.set(res.body.id, product.id);
    return res.body.id as string;
  };
  const advance = async (id: string, amount: number, books = alphaBooks, cookie = owner) => {
    const res = await send('post', PAYMENTS, cookie, {
      id,
      key: randomUUID(),
      body: { amount, paymentMethodId: books.cash },
    });
    if (res.status !== 201) throw new Error(`advance ${res.status}: ${res.text}`);
  };
  const receive = (id: string, body?: object, cookie = owner, key: string | null = randomUUID()) =>
    send('post', RECEIVE, cookie, { id, key, ...(body ? { body } : {}) });
  const weekly = (firstDate: string, installmentAmount = 100_000) => ({ frequency: 'WEEKLY', installmentAmount, firstDate });
  const events = async (id: string, prefix: string) =>
    (
      await db.auditLog.findMany({
        where: { organizationId: alpha.organization.id, metadata: { path: ['event'], string_starts_with: prefix } },
        orderBy: { createdAt: 'asc' },
      })
    ).filter((row) => JSON.stringify(row, (_, value) => (typeof value === 'bigint' ? value.toString() : value)).includes(id));
  const untouched = async (id: string) => {
    const purchase = await db.purchase.findUniqueOrThrow({ where: { id } });
    const product = await db.product.findUniqueOrThrow({ where: { id: productOf.get(id) ?? '' } });
    return {
      status: purchase.status,
      plan: purchase.planFrequency,
      payments: await db.supplierPayment.count({ where: { purchaseId: id, isDeleted: false } }),
      stock: product.currentStock,
      cost: product.costPrice.toNumber(),
    };
  };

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

  it('pagada completa descuenta los anticipos: paga lo que falta con el medio escogido y deja el saldo en 0', async () => {
    const id = await createPurchase();
    await advance(id, 200_000);

    const res = await receive(id, { payment: { paymentMethodId: alphaBooks.transfer } });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'RECEIVED', total: 511_200, paid: 511_200, balance: 0, paymentStatus: 'PAID', plan: null });
    expect(res.body.payments.map((row: { amount: number; paymentMethod: { name: string }; paymentDate: string }) => [row.amount, row.paymentMethod.name, row.paymentDate])).toEqual([
      [200_000, 'Efectivo', today],
      [311_200, 'Transferencia', today],
    ]);
  });

  it('queda debiendo con pago inicial y plan: el plan cubre lo que queda después del pago inicial', async () => {
    const id = await createPurchase();
    await advance(id, 200_000);

    const res = await receive(id, {
      payment: { paymentMethodId: alphaBooks.transfer, amount: 111_200 },
      plan: weekly(daysFromToday(7)),
    });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ paid: 311_200, balance: 200_000, paymentStatus: 'OWING', overdue: 0 });
    expect(res.body.plan).toEqual({ frequency: 'WEEKLY', installmentAmount: 100_000, firstDate: daysFromToday(7) });
    expect(res.body.installments).toEqual([
      { number: 1, dueDate: daysFromToday(7), amount: 100_000, pending: 100_000, status: 'UPCOMING' },
      { number: 2, dueDate: daysFromToday(14), amount: 100_000, pending: 100_000, status: 'UPCOMING' },
    ]);
    expect(res.body.nextInstallment).toEqual({ dueDate: daysFromToday(7), amount: 100_000 });
  });

  it('queda debiendo solo con plan, sin pago inicial: las cuotas cubren todo lo que falta', async () => {
    const id = await createPurchase();
    await advance(id, 200_000);

    const res = await receive(id, { plan: { frequency: 'ONCE', firstDate: daysFromToday(30) } });

    expect(res.body).toMatchObject({ paid: 200_000, balance: 311_200 });
    expect(res.body.installments).toEqual([
      { number: 1, dueDate: daysFromToday(30), amount: 311_200, pending: 311_200, status: 'UPCOMING' },
    ]);
  });

  it.each([
    ['sin cuerpo (una versión anterior de la app)', undefined],
    ['con un cuerpo vacío', {}],
  ])('%s: se recibe y queda debiendo lo que falta, sin plan', async (_, body) => {
    const id = await createPurchase();
    await advance(id, 200_000);

    const res = await receive(id, body);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      status: 'RECEIVED',
      paid: 200_000,
      balance: 311_200,
      paymentStatus: 'OWING',
      overdue: 0,
      plan: null,
      installments: [],
      nextInstallment: null,
    });
  });

  it('si los anticipos cubren el total, la compra queda pagada sin pedir otro pago', async () => {
    const id = await createPurchase();
    await advance(id, 511_200);

    const res = await receive(id);

    expect(res.body).toMatchObject({ paid: 511_200, balance: 0, paymentStatus: 'PAID', plan: null });
    expect(res.body.payments).toHaveLength(1);
  });

  it('con los anticipos cubriendo el total, un pago o un plan no tienen qué cubrir: 422 y nada cambia', async () => {
    const id = await createPurchase();
    await advance(id, 511_200);

    const withPayment = await receive(id, { payment: { paymentMethodId: alphaBooks.cash } });
    const withPlan = await receive(id, { plan: weekly(today) });

    expect([withPayment.status, withPlan.status]).toEqual([422, 409]);
    expect(withPayment.body.detail).toBe('Los anticipos ya cubren el total de la compra: no queda nada por pagar');
    expect(withPlan.body.detail).toBe('La compra ya está pagada: no tiene saldo para un plan');
    expect(await untouched(id)).toEqual({ status: 'PENDING', plan: null, payments: 1, stock: 10, cost: 100 });
  });

  it('un pago inicial mayor que lo que falta es 422, y no se recibe ni queda ningún pago', async () => {
    const id = await createPurchase();
    await advance(id, 200_000);

    const res = await receive(id, { payment: { paymentMethodId: alphaBooks.cash, amount: 400_000 } });

    expect(res.status).toBe(422);
    expect(res.body.detail).toBe('El pago supera el saldo por pagar de la compra: $ 311.200');
    expect(await untouched(id)).toEqual({ status: 'PENDING', plan: null, payments: 1, stock: 10, cost: 100 });
  });

  it('si el plan falla no queda nada: ni la recepción, ni el stock, ni el pago inicial', async () => {
    const id = await createPurchase();

    const res = await receive(id, { payment: { paymentMethodId: alphaBooks.cash, amount: 11_200 }, plan: weekly(today, 1_000) });

    expect(res.status).toBe(422);
    expect(res.body.detail).toBe('El plan no puede tener más de 120 cuotas: sube el valor de la cuota');
    expect(await untouched(id)).toEqual({ status: 'PENDING', plan: null, payments: 0, stock: 10, cost: 100 });
    expect(await db.stockMovement.count({ where: { reference: id } })).toBe(0);
    expect(await events(id, 'supplier_payment.')).toHaveLength(0);
  });

  it('un medio de pago de crédito, inactivo, de otra organización o inexistente es 422 y nada cambia', async () => {
    const id = await createPurchase();

    const results = await Promise.all(
      [alphaBooks.credit, alphaBooks.retired, betaBooks.cash, randomUUID()].map((paymentMethodId) =>
        receive(id, { payment: { paymentMethodId } }),
      ),
    );

    expect(results.map((res) => res.status)).toEqual([422, 422, 422, 422]);
    expect(results.map((res) => res.body.detail)).toEqual([
      'Un pago a proveedor no se hace a crédito',
      'El medio de pago no existe o está inactivo',
      'El medio de pago no existe o está inactivo',
      'El medio de pago no existe o está inactivo',
    ]);
    expect(await untouched(id)).toMatchObject({ status: 'PENDING', payments: 0 });
  });

  it('un cuerpo con campos de más es 422', async () => {
    const id = await createPurchase();

    const res = await receive(id, { payment: { paymentMethodId: alphaBooks.cash, paymentDate: today } });

    expect(res.status).toBe(422);
    expect(await untouched(id)).toMatchObject({ status: 'PENDING' });
  });

  it('el stock, el costo promedio y el aviso de precio bajo el costo no cambian al pagar', async () => {
    const id = await createPurchase(160);
    const second = await send('post', PURCHASES, owner, {
      key: randomUUID(),
      body: {
        supplierId: alphaBooks.supplierId,
        items: [{ productId: alphaBooks.boots, quantity: 5, unitCost: 13_000 }],
      },
    });

    const res = await receive(id, { payment: { paymentMethodId: alphaBooks.cash } });
    const below = await receive(second.body.id, { payment: { paymentMethodId: alphaBooks.cash, amount: 5_000 } });

    expect(res.body.belowCost).toEqual([]);
    expect(below.body.belowCost).toEqual([
      expect.objectContaining({ name: 'Aceite vegetal 1 L', previousCost: 9_000, costPrice: 13_000, salePrice: 12_000, lossPerUnit: 1_000 }),
    ]);
    const atun = await db.product.findUniqueOrThrow({ where: { id: productOf.get(id) ?? '' } });
    expect(atun.costPrice.toNumber()).toBe(110);
    expect(atun.currentStock).toBe(12);
    expect(await db.stockMovement.count({ where: { reference: id, type: 'IN', quantity: 2 } })).toBe(1);
    expect(below.body).toMatchObject({ paid: 5_000, balance: 60_000 });
  });

  it('repetir la misma Idempotency-Key no duplica el pago ni el plan', async () => {
    const id = await createPurchase();
    const key = randomUUID();
    const body = { payment: { paymentMethodId: alphaBooks.cash, amount: 11_200 }, plan: weekly(daysFromToday(7), 250_000) };

    const first = await receive(id, body, owner, key);
    const again = await receive(id, body, owner, key);

    expect(first.status).toBe(200);
    expect(again.status).toBe(200);
    expect(again.body).toEqual(first.body);
    expect(await untouched(id)).toMatchObject({ payments: 1, plan: 'WEEKLY' });
  });

  it('la misma Idempotency-Key con otro pago es 422 y no guarda el segundo', async () => {
    const id = await createPurchase();
    const key = randomUUID();
    await receive(id, { payment: { paymentMethodId: alphaBooks.cash, amount: 11_200 } }, owner, key);

    const other = await receive(id, { payment: { paymentMethodId: alphaBooks.cash, amount: 500_000 } }, owner, key);

    expect(other.status).toBe(422);
    expect((await untouched(id)).payments).toBe(1);
  });

  it('recibir una compra ya recibida con pago es 409 y no registra otro pago', async () => {
    const id = await createPurchase();
    await receive(id, { payment: { paymentMethodId: alphaBooks.cash, amount: 11_200 } });

    const again = await receive(id, { payment: { paymentMethodId: alphaBooks.cash, amount: 11_200 } });

    expect(again.status).toBe(409);
    expect((await untouched(id)).payments).toBe(1);
  });

  it('el pago inicial y el plan quedan en la Bitácora junto a la recepción', async () => {
    const id = await createPurchase();

    await receive(id, { payment: { paymentMethodId: alphaBooks.transfer, amount: 111_200 }, plan: weekly(daysFromToday(7)) });

    expect(await events(id, 'purchase.received')).toHaveLength(1);
    const [payment] = await events(id, 'supplier_payment.created');
    expect(payment?.newValues).toMatchObject({ amount: 111_200, paymentMethodId: alphaBooks.transfer, paymentDate: today });
    const [plan] = await events(id, 'payment_plan.created');
    expect(plan?.newValues).toMatchObject({ frequency: 'WEEKLY', installmentAmount: 100_000, firstDate: daysFromToday(7) });
  });

  it('el administrador recibe 403 y la compra sigue pendiente', async () => {
    const id = await createPurchase();

    const res = await receive(id, { payment: { paymentMethodId: alphaBooks.cash } }, admin);

    expect(res.status).toBe(403);
    expect(await untouched(id)).toMatchObject({ status: 'PENDING', payments: 0 });
  });

  it('otra organización no recibe ni paga una compra ajena: 404', async () => {
    const id = await createPurchase();

    const res = await receive(id, { payment: { paymentMethodId: betaBooks.cash } }, betaOwner);

    expect(res.status).toBe(404);
    expect(await untouched(id)).toMatchObject({ status: 'PENDING', payments: 0 });
    expect((await send('get', PURCHASE, owner, { id })).body.status).toBe('PENDING');
  });
});
