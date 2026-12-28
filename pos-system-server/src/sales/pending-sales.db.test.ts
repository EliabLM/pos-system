import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Member, type Tenant } from '../test/fixtures.js';

const PENDING = '/api/v1/pending-sales';

interface Shop {
  scarce: { id: string; name: string };
  plenty: { id: string; name: string };
  cash: string;
  seller: string;
}

describe('venta pendiente de aprobación', { timeout: 20_000 }, () => {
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
    const product = (name: string, currentStock: number) =>
      db.product.create({
        data: { organizationId, name, costPrice: 1_000, salePrice: 3_000, currentStock },
        select: { id: true, name: true },
      });
    return {
      scarce: await product('Panela', 2),
      plenty: await product('Arroz', 1_000),
      cash: (await db.paymentMethod.create({ data: { organizationId, name: 'Efectivo', type: 'CASH' } })).id,
      seller: (await db.seller.create({ data: { organizationId, name: 'Vendedora' } })).id,
    };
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

  const cashierWithShift = async (tenant: Tenant, label: string) => {
    const cashier = await fixtures.createUser(label);
    await db.membership.create({
      data: { userId: cashier.id, organizationId: tenant.organization.id, role: 'ADMIN', defaultStoreId: tenant.store.id },
    });
    return { cashier, shiftId: await openShift(tenant, cashier, label) };
  };

  const send = async (member: Member, body: unknown, key: string | null = randomUUID()) => {
    const req = request(app).post(PENDING).set('cookie', await as(member));
    if (key) req.set('idempotency-key', key);
    const res = await req.send(body as object);
    assertMatchesContract(contract, res, 'post', PENDING);
    return res;
  };

  const withdraw = async (member: Member, id: string, key: string = randomUUID()) => {
    const res = await request(app)
      .post(`${PENDING}/${id}/withdraw`)
      .set('cookie', await as(member))
      .set('idempotency-key', key)
      .send();
    assertMatchesContract(contract, res, 'post', `${PENDING}/{id}/withdraw`);
    return res;
  };

  const list = async (member: Member, query = '') => {
    const res = await request(app).get(`${PENDING}${query}`).set('cookie', await as(member));
    assertMatchesContract(contract, res, 'get', PENDING);
    return res;
  };

  const detail = async (member: Member, id: string) => {
    const res = await request(app).get(`${PENDING}/${id}`).set('cookie', await as(member));
    assertMatchesContract(contract, res, 'get', `${PENDING}/{id}`);
    return res;
  };

  const shortSale = (shop: Shop, overrides: Record<string, unknown> = {}) => ({
    sellerId: shop.seller,
    status: 'PAID',
    items: [
      { productId: shop.scarce.id, quantity: 3 },
      { productId: shop.plenty.id, quantity: 1 },
    ],
    payments: [{ paymentMethodId: shop.cash, amount: 12_000 }],
    ...overrides,
  });

  const stockOf = async (productId: string) =>
    (await db.product.findUniqueOrThrow({ where: { id: productId }, select: { currentStock: true } })).currentStock;

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa-pendiente');
    beta = await fixtures.createTenant('beta-pendiente');
    alphaShop = await shopOf(alpha);
    betaShop = await shopOf(beta);
  });
  afterAll(async () => {
    await fixtures.cleanUp();
  });

  it('el administrador envía la venta sin stock: queda pendiente sin descontar stock ni cobrar nada', async () => {
    const { cashier, shiftId } = await cashierWithShift(alpha, 'alfa-envia');

    const res = await send(cashier, shortSale(alphaShop, { notes: 'Lo lleva hoy' }));

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      status: 'PENDING',
      saleStatus: 'PAID',
      total: 12_000,
      notes: 'Lo lleva hoy',
      shiftId,
      store: { id: alpha.store.id, name: alpha.store.name },
      seller: { id: alphaShop.seller, name: 'Vendedora' },
      customer: null,
      requestedBy: { id: cashier.id, name: cashier.name },
      resolvedBy: null,
      resolvedAt: null,
      reason: null,
      saleId: null,
      shortages: [{ productId: alphaShop.scarce.id, productName: 'Panela', requested: 3, available: 2 }],
    });
    expect(res.body.items).toEqual(
      expect.arrayContaining([
        { id: expect.any(String), productId: alphaShop.scarce.id, productName: 'Panela', quantity: 3, unitPrice: 3_000, subtotal: 9_000 },
        { id: expect.any(String), productId: alphaShop.plenty.id, productName: 'Arroz', quantity: 1, unitPrice: 3_000, subtotal: 3_000 },
      ]),
    );
    expect(res.body.payments).toEqual([
      { id: expect.any(String), amount: 12_000, reference: null, paymentMethod: { id: alphaShop.cash, name: 'Efectivo', type: 'CASH' } },
    ]);
    expect(await stockOf(alphaShop.scarce.id)).toBe(2);
    expect(await db.sale.count({ where: { shiftId } })).toBe(0);
    expect(await db.salePayment.count({ where: { shiftId } })).toBe(0);
    const summary = await request(app).get('/api/v1/shifts/current/summary').set('cookie', await as(cashier));
    expect(summary.body.summary.salesCount).toBe(0);
    const audit = await db.auditLog.findFirst({ where: { targetId: res.body.id, actorUserId: cashier.id } });
    expect(audit?.metadata).toEqual({ event: 'sale.approval_requested', channel: 'APP' });
    expect(audit?.createdAt).toBeInstanceOf(Date);
  });

  it('guarda una venta a crédito con su vencimiento y su pago inicial', async () => {
    const { cashier } = await cashierWithShift(alpha, 'alfa-credito');
    const customer = await db.customer.create({
      data: { organizationId: alpha.organization.id, firstName: 'Ana', lastName: 'Pérez' },
    });
    const res = await send(
      cashier,
      shortSale(alphaShop, {
        status: 'CREDIT',
        customerId: customer.id,
        dueDate: '2027-01-15',
        payments: [{ paymentMethodId: alphaShop.cash, amount: 2_000 }],
      }),
    );
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      saleStatus: 'CREDIT',
      dueDate: '2027-01-15',
      total: 12_000,
      customer: { id: customer.id },
    });
  });

  it('a crédito sin cliente no se envía a aprobación (422) y no guarda nada', async () => {
    const { cashier, shiftId } = await cashierWithShift(alpha, 'alfa-credito-sin-cliente');
    const before = await db.pendingSale.count({ where: { shiftId } });

    const res = await send(cashier, shortSale(alphaShop, { status: 'CREDIT', dueDate: '2027-01-15', payments: [] }));

    expect(res.status).toBe(422);
    expect(res.body.detail).toBe('La venta a crédito necesita un cliente: escoge a quién se le vende');
    expect(await db.pendingSale.count({ where: { shiftId } })).toBe(before);
    expect(await stockOf(alphaShop.scarce.id)).toBe(2);
  });

  it('una venta pagada sin cliente se envía a aprobación como siempre', async () => {
    const { cashier } = await cashierWithShift(alpha, 'alfa-pagada-sin-cliente');

    const res = await send(cashier, shortSale(alphaShop));

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ saleStatus: 'PAID', customer: null });
  });

  it('guarda la unidad de medida de cada línea, como la venta de la web', async () => {
    const { cashier } = await cashierWithShift(alpha, 'alfa-unidad');
    const unit = await db.unitMeasure.create({
      data: { organizationId: alpha.organization.id, name: 'Libra', abbreviation: 'lb' },
    });
    const res = await send(
      cashier,
      shortSale(alphaShop, {
        items: [{ productId: alphaShop.scarce.id, quantity: 3, unitMeasureId: unit.id }],
        payments: [{ paymentMethodId: alphaShop.cash, amount: 9_000 }],
      }),
    );

    expect(res.status).toBe(201);
    const saved = await db.pendingSaleItem.findMany({ where: { pendingSaleId: res.body.id } });
    expect(saved.map((item) => item.unitMeasureId)).toEqual([unit.id]);
  });

  it('un campo desconocido, en el cuerpo, en un ítem o en un pago, responde 422 y no deja nada pendiente', async () => {
    const { cashier, shiftId } = await cashierWithShift(alpha, 'alfa-campo-de-mas');
    const { items, payments } = shortSale(alphaShop);

    const inBody = await send(cashier, shortSale(alphaShop, { saleDate: new Date().toISOString() }));
    const inItem = await send(cashier, shortSale(alphaShop, { items: items.map((item) => ({ ...item, zzz: 1 })) }));
    const inPayment = await send(cashier, shortSale(alphaShop, { payments: payments.map((row) => ({ ...row, zzz: 1 })) }));

    for (const res of [inBody, inItem, inPayment]) {
      expect(res.status).toBe(422);
      expect(res.body.type).toBe('urn:pos-agil:problem:validation');
    }
    expect(await db.pendingSale.count({ where: { shiftId } })).toBe(0);
  });

  describe('reglas al enviar', () => {
    it('con stock suficiente responde 409: se registra la venta, sin aprobación', async () => {
      const { cashier } = await cashierWithShift(alpha, 'alfa-alcanza');
      const res = await send(cashier, shortSale(alphaShop, { items: [{ productId: alphaShop.plenty.id, quantity: 4 }] }));
      expect(res.status).toBe(409);
      expect(res.body.detail).toBe('Hay stock suficiente: registra la venta sin pedir aprobación');
    });

    it('el propietario no envía ventas para aprobación (403)', async () => {
      await openShift(alpha, alpha.owner, 'alfa-propietario');
      const res = await send(alpha.owner, shortSale(alphaShop));
      expect(res.status).toBe(403);
      expect(res.body.detail).toBe('Solo un administrador envía una venta para aprobación');
    });

    it('sin turno abierto responde 409', async () => {
      const res = await send(alpha.admin, shortSale(alphaShop));
      expect(res.status).toBe(409);
      expect(res.body.detail).toBe('No tienes un turno abierto en esta tienda. Abre un turno para vender');
    });

    it('cumple las reglas de una venta: pagos que no suman el total son 422', async () => {
      const { cashier } = await cashierWithShift(alpha, 'alfa-pagos');
      const res = await send(cashier, shortSale(alphaShop, { payments: [{ paymentMethodId: alphaShop.cash, amount: 1_000 }] }));
      expect(res.status).toBe(422);
      expect(res.body.detail).toBe('El total de pagos no coincide con el total de la venta');
    });

    it('sin Idempotency-Key es 422; la misma clave no la guarda dos veces', async () => {
      const { cashier, shiftId } = await cashierWithShift(alpha, 'alfa-clave');
      expect((await send(cashier, shortSale(alphaShop), null)).status).toBe(422);
      const key = randomUUID();
      const first = await send(cashier, shortSale(alphaShop), key);
      const again = await send(cashier, shortSale(alphaShop), key);
      expect(again.body).toEqual(first.body);
      expect(await db.pendingSale.count({ where: { shiftId } })).toBe(1);
    });
  });

  describe('ver sus pendientes', () => {
    it('el administrador ve solo las suyas; el propietario, todas las de su organización', async () => {
      const { cashier: mine } = await cashierWithShift(alpha, 'alfa-mias');
      const { cashier: other } = await cashierWithShift(alpha, 'alfa-otras');
      const own = await send(mine, shortSale(alphaShop));
      const theirs = await send(other, shortSale(alphaShop));

      const res = await list(mine);
      expect(res.status).toBe(200);
      const ids = res.body.data.map((sale: { id: string }) => sale.id);
      expect(ids).toContain(own.body.id);
      expect(ids).not.toContain(theirs.body.id);
      expect(res.body.data.every((sale: { requestedBy: { id: string } }) => sale.requestedBy.id === mine.id)).toBe(true);

      const owner = (await list(alpha.owner, '?limit=100')).body.data.map((sale: { id: string }) => sale.id);
      expect(owner).toEqual(expect.arrayContaining([own.body.id, theirs.body.id]));

      expect((await detail(mine, own.body.id)).body.id).toBe(own.body.id);
      expect((await detail(mine, theirs.body.id)).status).toBe(404);
    });

    it('filtra por estado', async () => {
      const { cashier } = await cashierWithShift(alpha, 'alfa-filtra');
      const kept = await send(cashier, shortSale(alphaShop));
      const gone = await send(cashier, shortSale(alphaShop));
      await withdraw(cashier, gone.body.id);

      const pending = (await list(cashier, '?status=PENDING')).body.data.map((sale: { id: string }) => sale.id);
      const cancelled = (await list(cashier, '?status=CANCELLED')).body.data.map((sale: { id: string }) => sale.id);
      expect(pending).toEqual([kept.body.id]);
      expect(cancelled).toEqual([gone.body.id]);
    });

    it('pagina por cursor', async () => {
      const { cashier } = await cashierWithShift(alpha, 'alfa-pagina');
      const first = await send(cashier, shortSale(alphaShop));
      const second = await send(cashier, shortSale(alphaShop));
      const page1 = await list(cashier, '?limit=1');
      expect(page1.body.data.map((sale: { id: string }) => sale.id)).toEqual([second.body.id]);
      const page2 = await list(cashier, `?limit=1&cursor=${page1.body.pageInfo.nextCursor}`);
      expect(page2.body.data.map((sale: { id: string }) => sale.id)).toEqual([first.body.id]);
      expect(page2.body.pageInfo.nextCursor).toBeNull();
    });
  });

  describe('retirar', () => {
    it('quien la pidió la retira mientras espera: queda cancelada y auditada', async () => {
      const { cashier } = await cashierWithShift(alpha, 'alfa-retira');
      const sent = await send(cashier, shortSale(alphaShop));

      const res = await withdraw(cashier, sent.body.id);

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        id: sent.body.id,
        status: 'CANCELLED',
        reason: 'Retirada por quien la pidió',
        resolvedBy: { id: cashier.id, name: cashier.name },
        resolvedAt: expect.any(String),
        shortages: [],
      });
      expect(await stockOf(alphaShop.scarce.id)).toBe(2);
      const audit = await db.auditLog.findFirst({ where: { targetId: sent.body.id, metadata: { equals: { event: 'sale.approval_withdrawn', channel: 'APP' } } } });
      expect(audit?.actorUserId).toBe(cashier.id);
    });

    it('retirarla otra vez responde 409; con la misma clave repite la respuesta', async () => {
      const { cashier } = await cashierWithShift(alpha, 'alfa-dos-veces');
      const sent = await send(cashier, shortSale(alphaShop));
      const key = randomUUID();
      const first = await withdraw(cashier, sent.body.id, key);
      expect((await withdraw(cashier, sent.body.id, key)).body).toEqual(first.body);

      const again = await withdraw(cashier, sent.body.id);
      expect(again.status).toBe(409);
      expect(again.body.detail).toBe('Esta venta ya está cancelada');
    });

    it('solo quien la pidió: el propietario recibe 403 y otro administrador 404', async () => {
      const { cashier } = await cashierWithShift(alpha, 'alfa-solo-quien');
      const { cashier: other } = await cashierWithShift(alpha, 'alfa-otro-admin');
      const sent = await send(cashier, shortSale(alphaShop));

      const byOwner = await withdraw(alpha.owner, sent.body.id);
      expect(byOwner.status).toBe(403);
      expect(byOwner.body.detail).toBe('Solo quien pidió la aprobación puede retirarla');
      expect((await withdraw(other, sent.body.id)).status).toBe(404);
      expect((await detail(cashier, sent.body.id)).body.status).toBe('PENDING');
    });
  });

  describe('aislamiento entre organizaciones', () => {
    it('ninguna organización ve ni retira las pendientes de otra', async () => {
      const { cashier } = await cashierWithShift(alpha, 'alfa-aislada');
      const sent = await send(cashier, shortSale(alphaShop));
      const { cashier: foreign } = await cashierWithShift(beta, 'beta-ajena');

      expect((await detail(beta.owner, sent.body.id)).status).toBe(404);
      expect((await list(beta.owner, '?limit=100')).body.data.map((sale: { id: string }) => sale.id)).not.toContain(
        sent.body.id,
      );
      expect((await withdraw(foreign, sent.body.id)).status).toBe(404);
    });

    it('no envía con productos de otra organización (422)', async () => {
      const { cashier } = await cashierWithShift(alpha, 'alfa-producto-ajeno');
      const res = await send(cashier, shortSale(alphaShop, { items: [{ productId: betaShop.scarce.id, quantity: 3 }] }));
      expect(res.status).toBe(422);
    });
  });

  it('sin sesión responde 401', async () => {
    const res = await request(app).get(PENDING);
    assertMatchesContract(contract, res, 'get', PENDING);
    expect(res.status).toBe(401);
  });
});
