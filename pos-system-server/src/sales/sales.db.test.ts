import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Member, type Tenant } from '../test/fixtures.js';

const SALES = '/api/v1/sales';

interface Shop {
  rice: { id: string; name: string };
  oil: { id: string; name: string };
  cash: string;
  transfer: string;
  credit: string;
  seller: string;
  customer: string;
}

describe('ventas: crear venta', { timeout: 20_000 }, () => {
  const app = createApp({ webUrl: 'https://pos.example.test' });
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let beta: Tenant;
  let alphaShop: Shop;
  let betaShop: Shop;
  let contract: OpenApiDocument;
  const cookies = new Map<string, string>();

  const as = async (member: Member) => {
    const cached = cookies.get(member.email);
    if (cached) return cached;
    const cookie = await signIn(app, member.email);
    cookies.set(member.email, cookie);
    return cookie;
  };

  const shopOf = async (tenant: Tenant): Promise<Shop> => {
    const organizationId = tenant.organization.id;
    const product = (name: string, salePrice: number) =>
      db.product.create({
        data: { organizationId, name, costPrice: 1_000, salePrice, currentStock: 1_000 },
        select: { id: true, name: true },
      });
    const method = async (name: string, type: 'CASH' | 'TRANSFER' | 'CREDIT') =>
      (await db.paymentMethod.create({ data: { organizationId, name, type } })).id;
    return {
      rice: await product('Arroz', 2_500),
      oil: await product('Aceite', 12_000.5),
      cash: await method('Efectivo', 'CASH'),
      transfer: await method('Transferencia', 'TRANSFER'),
      credit: await method('Crédito', 'CREDIT'),
      seller: (await db.seller.create({ data: { organizationId, name: 'Vendedora' } })).id,
      customer: (await db.customer.create({ data: { organizationId, firstName: 'Ana', lastName: 'Pérez' } })).id,
    };
  };

  const cashierWithShift = async (tenant: Tenant, label: string) => {
    const cashier = await fixtures.createUser(label);
    await db.membership.create({
      data: { userId: cashier.id, organizationId: tenant.organization.id, role: 'ADMIN', defaultStoreId: tenant.store.id },
    });
    return { cashier, shiftId: await openShift(tenant, cashier, label) };
  };

  const openShift = async (tenant: Tenant, member: Member, label: string) => {
    const caja = await db.cashRegister.create({
      data: { organizationId: tenant.organization.id, storeId: tenant.store.id, name: `Caja ${label}` },
    });
    const res = await request(app)
      .post('/api/v1/shifts')
      .set('cookie', await as(member))
      .set('idempotency-key', randomUUID())
      .send({ cashRegisterId: caja.id, base: 100_000 });
    if (res.status !== 201) throw new Error(`open ${res.status}: ${res.text}`);
    return res.body.id as string;
  };

  const sell = async (member: Member, body: unknown, key: string | null = randomUUID()) => {
    const req = request(app).post(SALES).set('cookie', await as(member));
    if (key) req.set('idempotency-key', key);
    const res = await req.send(body as object);
    assertMatchesContract(contract, res, 'post', SALES);
    return res;
  };

  const paidSale = (shop: Shop, overrides: Record<string, unknown> = {}) => ({
    sellerId: shop.seller,
    status: 'PAID',
    items: [
      { productId: shop.rice.id, quantity: 2 },
      { productId: shop.oil.id, quantity: 1 },
    ],
    payments: [
      { paymentMethodId: shop.cash, amount: 10_000 },
      { paymentMethodId: shop.transfer, amount: 7_000.5, reference: 'TRF-1' },
    ],
    ...overrides,
  });

  const stockOf = async (productId: string) =>
    (await db.product.findUniqueOrThrow({ where: { id: productId }, select: { currentStock: true } })).currentStock;
  const salesOf = (shiftId: string) => db.sale.count({ where: { shiftId } });
  const untilWaiting = async () => {
    for (let attempt = 0; attempt < 400; attempt += 1) {
      const [row] = await db.$queryRaw<{ waiting: number }[]>`
        SELECT count(*)::int AS waiting FROM pg_stat_activity
        WHERE datname = current_database() AND wait_event_type = 'Lock'`;
      if (row && row.waiting > 0) return;
      await sleep(10);
    }
    throw new Error('ninguna operación espera un bloqueo');
  };

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa-ventas');
    beta = await fixtures.createTenant('beta-ventas');
    alphaShop = await shopOf(alpha);
    betaShop = await shopOf(beta);
  });
  afterAll(async () => {
    await fixtures.cleanUp();
  });

  it('el administrador vende con dos medios de pago en su turno y ve el número de la venta', async () => {
    const { cashier, shiftId } = await cashierWithShift(alpha, 'alfa-vende');
    const [rice, oil] = [await stockOf(alphaShop.rice.id), await stockOf(alphaShop.oil.id)];

    const res = await sell(cashier, paidSale(alphaShop));

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      saleNumber: expect.stringMatching(/-\d{6}$/),
      status: 'PAID',
      overdue: false,
      shiftId,
      store: { id: alpha.store.id, name: alpha.store.name },
      seller: { id: alphaShop.seller, name: 'Vendedora' },
      customer: null,
      dueDate: null,
      total: 17_000.5,
      paid: 17_000.5,
      balance: 0,
    });
    expect(res.body.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ productId: alphaShop.rice.id, productName: 'Arroz', quantity: 2, unitPrice: 2_500, subtotal: 5_000 }),
        expect.objectContaining({ productId: alphaShop.oil.id, productName: 'Aceite', quantity: 1, unitPrice: 12_000.5, subtotal: 12_000.5 }),
      ]),
    );
    expect(res.body.payments.map((p: { amount: number; paymentMethod: { type: string } }) => [p.paymentMethod.type, p.amount]))
      .toEqual(expect.arrayContaining([['CASH', 10_000], ['TRANSFER', 7_000.5]]));
    expect(await stockOf(alphaShop.rice.id)).toBe(rice - 2);
    expect(await stockOf(alphaShop.oil.id)).toBe(oil - 1);
    expect(await db.salePayment.count({ where: { saleId: res.body.id, shiftId } })).toBe(2);
  });

  it('la web indica la tienda y la unidad de cada línea, como hasta ahora', async () => {
    const { cashier, shiftId } = await cashierWithShift(alpha, 'alfa-tienda-unidad');
    const unit = await db.unitMeasure.create({
      data: { organizationId: alpha.organization.id, name: 'Kilo alfa-tienda-unidad', abbreviation: 'kg' },
    });
    const body = paidSale(alphaShop, {
      storeId: alpha.store.id,
      items: [{ productId: alphaShop.rice.id, unitMeasureId: unit.id, quantity: 2 }],
      payments: [{ paymentMethodId: alphaShop.cash, amount: 5_000 }],
    });

    const res = await sell(cashier, body);

    expect(res.status).toBe(201);
    expect(res.body.shiftId).toBe(shiftId);
    const [line] = await db.saleItem.findMany({ where: { saleId: res.body.id }, select: { unitMeasureId: true } });
    expect(line?.unitMeasureId).toBe(unit.id);
  });

  it('una tienda distinta de la del turno no vende: el administrador recibe 403', async () => {
    const { cashier, shiftId } = await cashierWithShift(alpha, 'alfa-otra-tienda');
    const other = await db.store.create({
      data: { organizationId: alpha.organization.id, name: 'Tienda sur', address: 'Calle 9', saleNumberPrefix: 'S' },
    });

    const res = await sell(cashier, paidSale(alphaShop, { storeId: other.id }));

    expect(res.status).toBe(403);
    expect(await salesOf(shiftId)).toBe(0);
  });

  it('deja una venta a crédito con fecha de vencimiento y un pago inicial', async () => {
    const { cashier } = await cashierWithShift(alpha, 'alfa-credito');
    const customer = await db.customer.create({
      data: { organizationId: alpha.organization.id, firstName: 'Ana', lastName: 'Pérez' },
    });

    const res = await sell(
      cashier,
      paidSale(alphaShop, {
        status: 'CREDIT',
        customerId: customer.id,
        dueDate: '2027-01-15',
        payments: [{ paymentMethodId: alphaShop.cash, amount: 2_000.5 }],
      }),
    );

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      status: 'CREDIT',
      dueDate: '2027-01-15',
      customer: { id: customer.id, name: 'Ana Pérez' },
      paid: 2_000.5,
      balance: 15_000,
    });
    const unpaid = await sell(
      cashier,
      paidSale(alphaShop, { status: 'CREDIT', customerId: customer.id, dueDate: '2027-01-15', payments: [] }),
    );
    expect(unpaid.status).toBe(201);
    expect(unpaid.body).toMatchObject({ paid: 0, balance: 17_000.5 });
  });

  it('una venta pagada sin cliente se registra como siempre', async () => {
    const { cashier } = await cashierWithShift(alpha, 'alfa-pagada-sin-cliente');

    const res = await sell(cashier, paidSale(alphaShop));

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ status: 'PAID', customer: null, balance: 0 });
  });

  it('a crédito sin cliente dice qué falta y no deja nada guardado', async () => {
    const { cashier, shiftId } = await cashierWithShift(alpha, 'alfa-credito-sin-cliente');
    const rice = await stockOf(alphaShop.rice.id);

    const res = await sell(cashier, paidSale(alphaShop, { status: 'CREDIT', dueDate: '2027-01-15', payments: [] }));

    expect(res.status).toBe(422);
    expect(res.body.detail).toBe('La venta a crédito necesita un cliente: escoge a quién se le vende');
    expect(await salesOf(shiftId)).toBe(0);
    expect(await stockOf(alphaShop.rice.id)).toBe(rice);
  });

  it('un campo desconocido, en el cuerpo, en un ítem o en un pago, responde 422 y no vende nada', async () => {
    const { cashier, shiftId } = await cashierWithShift(alpha, 'alfa-campo-de-mas');
    const rice = await stockOf(alphaShop.rice.id);
    const { items, payments } = paidSale(alphaShop);

    const inBody = await sell(cashier, paidSale(alphaShop, { zzz: 1 }));
    const inItem = await sell(cashier, paidSale(alphaShop, { items: items.map((item) => ({ ...item, zzz: 1 })) }));
    const inPayment = await sell(cashier, paidSale(alphaShop, { payments: payments.map((row) => ({ ...row, zzz: 1 })) }));

    for (const res of [inBody, inItem, inPayment]) {
      expect(res.status).toBe(422);
      expect(res.body.type).toBe('urn:pos-agil:problem:validation');
    }
    expect(await salesOf(shiftId)).toBe(0);
    expect(await stockOf(alphaShop.rice.id)).toBe(rice);
  });

  describe('las tres reglas nuevas', () => {
    it.each([
      ['pagada sin pagos', { payments: [] }, 'Una venta pagada necesita sus pagos: registra con qué pagó el cliente'],
      [
        'pagada con pagos que no suman el total',
        { payments: [{ paymentMethodId: 'cash', amount: 17_000 }] },
        'El total de pagos no coincide con el total de la venta',
      ],
      ['a crédito sin vencimiento', { status: 'CREDIT', payments: [] }, 'La venta a crédito necesita la fecha de vencimiento'],
      [
        'a crédito sin cliente',
        { status: 'CREDIT', dueDate: '2027-01-15', payments: [] },
        'La venta a crédito necesita un cliente: escoge a quién se le vende',
      ],
      [
        'a crédito con cliente nulo y pago inicial',
        { status: 'CREDIT', dueDate: '2027-01-15', customerId: null, payments: [{ paymentMethodId: 'cash', amount: 1_000 }] },
        'La venta a crédito necesita un cliente: escoge a quién se le vende',
      ],
      [
        'con el medio de pago Crédito',
        { status: 'CREDIT', customerId: 'ana', dueDate: '2027-01-15', payments: [{ paymentMethodId: 'credit', amount: 1_000 }] },
        'El medio de pago Crédito ya no se usa: deja la venta a crédito y registra solo lo que el cliente pagó',
      ],
    ])('rechaza la venta %s (422) sin guardar nada', async (_label, overrides, detail) => {
      const { cashier, shiftId } = await cashierWithShift(alpha, `alfa-regla-${randomUUID().slice(0, 8)}`);
      const methodIds: Record<string, string> = { cash: alphaShop.cash, credit: alphaShop.credit };
      const payments = (overrides as { payments?: { paymentMethodId: string; amount: number }[] }).payments?.map(
        (payment) => ({ ...payment, paymentMethodId: methodIds[payment.paymentMethodId] }),
      );
      const rice = await stockOf(alphaShop.rice.id);
      const ana = await db.customer.create({ data: { organizationId: alpha.organization.id, firstName: 'Ana', lastName: 'Ruiz' } });
      const withCustomer = { ...overrides, ...((overrides as { customerId?: string }).customerId === 'ana' ? { customerId: ana.id } : {}) };

      const res = await sell(cashier, paidSale(alphaShop, { ...withCustomer, ...(payments ? { payments } : {}) }));

      expect(res.status).toBe(422);
      expect(res.body.detail).toBe(detail);
      expect(await salesOf(shiftId)).toBe(0);
      expect(await stockOf(alphaShop.rice.id)).toBe(rice);
    });

    it('rechaza pagos que superan el total', async () => {
      const { cashier } = await cashierWithShift(alpha, 'alfa-de-mas');
      const res = await sell(cashier, paidSale(alphaShop, { payments: [{ paymentMethodId: alphaShop.cash, amount: 20_000 }] }));
      expect(res.status).toBe(422);
      expect(res.body.detail).toBe('El total de pagos excede el total de la venta');
    });
  });

  describe('turno', () => {
    it('sin turno abierto responde 409 y no vende', async () => {
      const res = await sell(alpha.admin, paidSale(alphaShop));
      expect(res.status).toBe(409);
      expect(res.body.detail).toBe('No tienes un turno abierto en esta tienda. Abre un turno para vender');
    });

    it('con el turno en cierre responde 409 «Este turno está en cierre»', async () => {
      const { cashier, shiftId } = await cashierWithShift(alpha, 'alfa-en-cierre');
      const counted = await request(app)
        .post(`/api/v1/shifts/${shiftId}/count`)
        .set('cookie', await as(cashier))
        .set('idempotency-key', randomUUID())
        .send({ countedCash: 100_000 });
      expect(counted.status).toBe(200);

      const res = await sell(cashier, paidSale(alphaShop));

      expect(res.status).toBe(409);
      expect(res.body.detail).toBe('Este turno está en cierre');
      expect(await salesOf(shiftId)).toBe(0);
    });
  });

  describe('stock', () => {
    it('sin stock suficiente responde 409 con lo que falta por producto', async () => {
      const { cashier, shiftId } = await cashierWithShift(alpha, 'alfa-sin-stock');
      const scarce = await db.product.create({
        data: { organizationId: alpha.organization.id, name: 'Panela', costPrice: 1_000, salePrice: 3_000, currentStock: 2 },
      });

      const res = await sell(
        cashier,
        paidSale(alphaShop, {
          items: [{ productId: scarce.id, quantity: 3 }],
          payments: [{ paymentMethodId: alphaShop.cash, amount: 9_000 }],
        }),
      );

      expect(res.status).toBe(409);
      expect(res.body.shortages).toEqual([{ productId: scarce.id, productName: 'Panela', requested: 3, available: 2 }]);
      expect(await stockOf(scarce.id)).toBe(2);
      expect(await salesOf(shiftId)).toBe(0);
    });

    it('de dos ventas a la vez sobre la última unidad solo pasa una', async () => {
      const { cashier: first } = await cashierWithShift(alpha, 'alfa-ultima-1');
      const { cashier: second } = await cashierWithShift(alpha, 'alfa-ultima-2');
      const last = await db.product.create({
        data: { organizationId: alpha.organization.id, name: 'Último', costPrice: 1_000, salePrice: 4_000, currentStock: 1 },
      });
      const body = paidSale(alphaShop, {
        items: [{ productId: last.id, quantity: 1 }],
        payments: [{ paymentMethodId: alphaShop.cash, amount: 4_000 }],
      });

      const results = await Promise.all([sell(first, body), sell(second, body)]);

      expect(results.map((res) => res.status).sort()).toEqual([201, 409]);
      expect(await stockOf(last.id)).toBe(0);
    });
  });

  it('el administrador sin tienda asignada no vende (403)', async () => {
    const loose = await fixtures.createUser('alfa-sin-tienda');
    await db.membership.create({ data: { userId: loose.id, organizationId: alpha.organization.id, role: 'ADMIN' } });
    const res = await sell(loose, paidSale(alphaShop));
    expect(res.status).toBe(403);
    expect(res.body.detail).toBe('No tienes una tienda asignada. Pide al propietario que te asigne una');
  });

  describe('precio', () => {
    it('el administrador vende a precio de lista: otro precio es 403 «cambió»', async () => {
      const { cashier, shiftId } = await cashierWithShift(alpha, 'alfa-precio');
      const res = await sell(
        cashier,
        paidSale(alphaShop, {
          items: [{ productId: alphaShop.rice.id, quantity: 1, unitPrice: 2_000 }],
          payments: [{ paymentMethodId: alphaShop.cash, amount: 2_000 }],
        }),
      );
      expect(res.status).toBe(403);
      expect(res.body.detail).toBe('El precio de Arroz cambió. Recarga la venta');
      expect(await salesOf(shiftId)).toBe(0);
    });

    it('el propietario cambia el precio de una línea y la rebaja queda auditada', async () => {
      await openShift(alpha, alpha.owner, 'alfa-propietario');
      const res = await sell(
        alpha.owner,
        paidSale(alphaShop, {
          items: [{ productId: alphaShop.rice.id, quantity: 2, unitPrice: 2_000 }],
          payments: [{ paymentMethodId: alphaShop.cash, amount: 4_000 }],
        }),
      );
      expect(res.status).toBe(201);
      expect(res.body.total).toBe(4_000);
      const audit = await db.auditLog.findFirst({
        where: { targetId: res.body.id, actorUserId: alpha.owner.id, metadata: { path: ['event'], equals: 'sale.discount_applied' } },
      });
      expect(audit?.oldValues).toEqual({ items: [{ productId: alphaShop.rice.id, unitPrice: 2_500 }] });
      expect(audit?.newValues).toEqual({ items: [{ productId: alphaShop.rice.id, quantity: 2, unitPrice: 2_000 }] });
    });
  });

  describe('idempotencia (ADR 0003)', () => {
    it('reintentar con la misma clave no crea dos ventas ni descuenta dos veces', async () => {
      const { cashier, shiftId } = await cashierWithShift(alpha, 'alfa-reintento');
      const key = randomUUID();
      const rice = await stockOf(alphaShop.rice.id);

      const first = await sell(cashier, paidSale(alphaShop), key);
      const again = await sell(cashier, paidSale(alphaShop), key);

      expect(first.status).toBe(201);
      expect(again.status).toBe(201);
      expect(again.body).toEqual(first.body);
      expect(await salesOf(shiftId)).toBe(1);
      expect(await stockOf(alphaShop.rice.id)).toBe(rice - 2);
    });

    it('la misma clave a la vez crea una sola venta', async () => {
      const { cashier, shiftId } = await cashierWithShift(alpha, 'alfa-reintento-a-la-vez');
      const key = randomUUID();

      const results = await Promise.all([sell(cashier, paidSale(alphaShop), key), sell(cashier, paidSale(alphaShop), key)]);

      expect(results.map((res) => res.status)).toEqual([201, 201]);
      expect(results[1]?.body.id).toBe(results[0]?.body.id);
      expect(await salesOf(shiftId)).toBe(1);
    });

    it('la misma clave con otro cuerpo es 422, y sin clave también', async () => {
      const { cashier, shiftId } = await cashierWithShift(alpha, 'alfa-otra-venta');
      const key = randomUUID();
      expect((await sell(cashier, paidSale(alphaShop), key)).status).toBe(201);

      const other = await sell(cashier, paidSale(alphaShop, { notes: 'Otra' }), key);
      expect(other.status).toBe(422);
      const missing = await sell(cashier, paidSale(alphaShop), null);
      expect(missing.status).toBe(422);
      expect(missing.body.errors).toEqual([{ field: 'Idempotency-Key', message: expect.any(String) }]);
      expect(await salesOf(shiftId)).toBe(1);
    });

    it('una venta rechazada no gasta la clave: el reintento corregido pasa', async () => {
      const { cashier, shiftId } = await cashierWithShift(alpha, 'alfa-clave-libre');
      const key = randomUUID();
      const body = paidSale(alphaShop);
      const rejected = await request(app)
        .post(SALES)
        .set('cookie', await as(alpha.admin))
        .set('idempotency-key', key)
        .send(body);
      expect(rejected.status).toBe(409);
      expect((await sell(cashier, body, key)).status).toBe(201);
      expect(await salesOf(shiftId)).toBe(1);
    });
  });

  describe('aislamiento entre organizaciones', () => {
    it.each([
      ['un producto', (shop: Shop) => ({ items: [{ productId: shop.rice.id, quantity: 1 }] })],
      ['un vendedor', (shop: Shop) => ({ sellerId: shop.seller })],
      ['un medio de pago', (shop: Shop) => ({ payments: [{ paymentMethodId: shop.cash, amount: 17_000.5 }] })],
      ['un cliente', (shop: Shop) => ({ customerId: shop.customer })],
    ])('no vende con %s de otra organización (422)', async (_label, foreign) => {
      const { cashier, shiftId } = await cashierWithShift(alpha, `alfa-ajeno-${randomUUID().slice(0, 4)}`);
      const res = await sell(cashier, paidSale(alphaShop, foreign(betaShop)));
      expect(res.status).toBe(422);
      expect(await salesOf(shiftId)).toBe(0);
    });

    it('vende a un cliente de su organización', async () => {
      const { cashier } = await cashierWithShift(alpha, 'alfa-cliente');
      const res = await sell(cashier, paidSale(alphaShop, { customerId: alphaShop.customer }));
      expect(res.status).toBe(201);
      expect(res.body.customer).toMatchObject({ id: alphaShop.customer, name: 'Ana Pérez' });
    });

    it('cada organización numera y vende lo suyo', async () => {
      const { cashier } = await cashierWithShift(beta, 'beta-vende');
      const res = await sell(cashier, paidSale(betaShop));
      expect(res.status).toBe(201);
      expect(res.body.store.id).toBe(beta.store.id);
      expect(await db.sale.count({ where: { id: res.body.id, organizationId: beta.organization.id } })).toBe(1);
    });
  });

  describe('no vende con lo que está inactivo', () => {
    const organizationId = () => alpha.organization.id;
    it.each([
      [
        'un producto',
        async () => {
          const product = await db.product.create({
            data: { organizationId: organizationId(), name: `Inactivo ${randomUUID()}`, costPrice: 1, salePrice: 17_000.5, currentStock: 10, isActive: false },
          });
          return { items: [{ productId: product.id, quantity: 1 }] };
        },
      ],
      [
        'un medio de pago',
        async () => {
          const method = await db.paymentMethod.create({
            data: { organizationId: organizationId(), name: `Inactivo ${randomUUID()}`, type: 'CASH', isActive: false },
          });
          return { payments: [{ paymentMethodId: method.id, amount: 17_000.5 }] };
        },
      ],
      [
        'un vendedor',
        async () => {
          const seller = await db.seller.create({
            data: { organizationId: organizationId(), name: `Inactivo ${randomUUID()}`, isActive: false },
          });
          return { sellerId: seller.id };
        },
      ],
    ])('%s inactivo es 422 y no se vende', async (_label, inactive) => {
      const { cashier, shiftId } = await cashierWithShift(alpha, `alfa-inactivo-${randomUUID().slice(0, 4)}`);
      const res = await sell(cashier, paidSale(alphaShop, await inactive()));
      expect(res.status).toBe(422);
      expect(await salesOf(shiftId)).toBe(0);
    });
  });

  describe('cliente desactivado', () => {
    const DEACTIVATED = 'El cliente está desactivado: no se le puede vender';
    const newCustomer = async (isActive: boolean) =>
      (await db.customer.create({ data: { organizationId: alpha.organization.id, firstName: 'Luz', lastName: 'Mora', isActive } })).id;

    it('no recibe ventas nuevas, pagadas ni a crédito (422)', async () => {
      const { cashier, shiftId } = await cashierWithShift(alpha, 'alfa-desactivado');
      const customerId = await newCustomer(false);
      const rice = await stockOf(alphaShop.rice.id);

      for (const terms of [{}, { status: 'CREDIT', dueDate: '2027-01-15', payments: [] }]) {
        const res = await sell(cashier, paidSale(alphaShop, { customerId, ...terms }));
        expect(res.status).toBe(422);
        expect(res.body.detail).toBe(DEACTIVATED);
      }
      expect(await salesOf(shiftId)).toBe(0);
      expect(await stockOf(alphaShop.rice.id)).toBe(rice);
    });

    it('sigue abonando a la venta a crédito que ya tenía', async () => {
      const { cashier } = await cashierWithShift(alpha, 'alfa-abona-desactivado');
      const customerId = await newCustomer(true);
      const credit = paidSale(alphaShop, { customerId, status: 'CREDIT', dueDate: '2027-01-15', payments: [] });
      const sale = await sell(cashier, credit);
      expect(sale.status).toBe(201);
      await db.customer.update({ where: { id: customerId }, data: { isActive: false } });

      const res = await request(app)
        .post(`${SALES}/${sale.body.id}/payments`)
        .set('cookie', await as(cashier))
        .set('idempotency-key', randomUUID())
        .send({ paymentMethodId: alphaShop.cash, amount: 2_000.5 });

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ customer: { id: customerId }, paid: 2_000.5, balance: 15_000 });
    });

    it('si lo desactivan mientras se registra la venta, la venta espera y se rechaza', async () => {
      const { cashier, shiftId } = await cashierWithShift(alpha, 'alfa-desactiva-a-la-vez');
      const customerId = await newCustomer(true);
      const selling = await db.$transaction(
        async (tx) => {
          await tx.customer.update({ where: { id: customerId }, data: { isActive: false } });
          const response = sell(cashier, paidSale(alphaShop, { customerId }));
          await Promise.race([untilWaiting(), response]);
          return { response };
        },
        { timeout: 15_000 },
      );

      const res = await selling.response;

      expect(res.status).toBe(422);
      expect(res.body.detail).toBe(DEACTIVATED);
      expect(await salesOf(shiftId)).toBe(0);
    });
  });

  it('sin sesión responde 401 y no vende', async () => {
    const before = await db.sale.count({ where: { organizationId: alpha.organization.id } });
    const res = await request(app).post(SALES).set('idempotency-key', randomUUID()).send(paidSale(alphaShop));
    assertMatchesContract(contract, res, 'post', SALES);
    expect(res.status).toBe(401);
    expect(await db.sale.count({ where: { organizationId: alpha.organization.id } })).toBe(before);
  });

  it('valida el cuerpo (422 con los campos)', async () => {
    const { cashier } = await cashierWithShift(alpha, 'alfa-valida');
    for (const [overrides, field] of [
      [{ items: [] }, 'items'],
      [{ items: [{ productId: alphaShop.rice.id, quantity: 0 }] }, 'items.0.quantity'],
      [{ items: [{ productId: alphaShop.rice.id, quantity: 1.5 }] }, 'items.0.quantity'],
      [{ status: 'PENDING' }, 'status'],
      [{ sellerId: 'x' }, 'sellerId'],
      [{ dueDate: '15/01/2027' }, 'dueDate'],
      [{ payments: [{ paymentMethodId: alphaShop.cash, amount: 0 }] }, 'payments.0.amount'],
    ] as const) {
      const res = await sell(cashier, paidSale(alphaShop, overrides));
      expect(res.status, JSON.stringify(overrides)).toBe(422);
      expect(res.body.errors.map((error: { field: string }) => error.field)).toEqual([field]);
    }
  });

  it('admite una venta con fecha anterior: sus pagos toman esa fecha', async () => {
    const { cashier } = await cashierWithShift(alpha, 'alfa-fecha-anterior');
    const res = await sell(cashier, paidSale(alphaShop, { saleDate: '2026-12-01T15:00:00-05:00' }));
    expect(res.status).toBe(201);
    expect(res.body.saleDate).toBe('2026-12-01T20:00:00.000Z');
    expect(res.body.payments[0].paymentDate).toBe('2026-12-01T20:00:00.000Z');
  });
});
