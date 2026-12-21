import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Member, type Tenant } from '../test/fixtures.js';

const STATISTICS = '/api/v1/customers/{id}/statistics';
const PURCHASES = '/api/v1/customers/{id}/purchases';

describe('clientes: estadísticas e historial de compras', { timeout: 20_000 }, () => {
  const app = createApp({ webUrl: 'https://pos.example.test' });
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let beta: Tenant;
  let owner: string;
  let admin: string;
  let betaOwner: string;
  let contract: OpenApiDocument;
  let cashier: Member;
  let cashierCookie: string;
  let sellerId: string;
  let cashId: string;
  let rice: string;
  let oil: string;

  const write = async (path: string, body: object) => {
    const res = await request(app).post(path).set('cookie', cashierCookie).set('idempotency-key', randomUUID()).send(body);
    if (res.status !== 201) throw new Error(`${path} ${res.status}: ${res.text}`);
    return res.body as { id: string; saleNumber: string };
  };

  const newCustomer = async (firstName: string, extra: object = {}) =>
    (await db.customer.create({ data: { organizationId: alpha.organization.id, firstName, lastName: 'Pérez', ...extra } }))
      .id;

  const sell = async (
    customerId: string,
    items: { productId: string; quantity: number }[],
    saleDate: string,
    { dueDate }: { dueDate?: string } = {},
  ) => {
    const total = items.reduce((sum, item) => sum + item.quantity * (item.productId === rice ? 2_500 : 8_000), 0);
    const sale = await write('/api/v1/sales', {
      sellerId,
      customerId,
      status: dueDate ? 'CREDIT' : 'PAID',
      dueDate,
      items,
      payments: dueDate ? [] : [{ paymentMethodId: cashId, amount: total }],
    });
    await db.sale.update({ where: { id: sale.id }, data: { saleDate: new Date(saleDate) } });
    return sale;
  };

  const get = async (cookie: string, template: string, id: string, query: object = {}) => {
    const res = await request(app).get(template.replace('{id}', id)).set('cookie', cookie).query(query);
    assertMatchesContract(contract, res, 'get', template);
    return res;
  };

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa-historial');
    beta = await fixtures.createTenant('beta-historial');
    const organizationId = alpha.organization.id;
    cashier = await fixtures.createUser('alfa-historial-caja');
    await db.membership.create({
      data: { userId: cashier.id, organizationId, role: 'ADMIN', defaultStoreId: alpha.store.id },
    });
    [owner, admin, betaOwner, cashierCookie] = [
      await signIn(app, alpha.owner.email),
      await signIn(app, alpha.admin.email),
      await signIn(app, beta.owner.email),
      await signIn(app, cashier.email),
    ];
    const caja = await db.cashRegister.create({ data: { organizationId, storeId: alpha.store.id, name: 'Caja' } });
    await write('/api/v1/shifts', { cashRegisterId: caja.id, base: 0 });
    const product = async (name: string, salePrice: number) =>
      (await db.product.create({ data: { organizationId, name, costPrice: 1_000, salePrice, currentStock: 1_000 } })).id;
    rice = await product('Arroz', 2_500);
    oil = await product('Aceite', 8_000);
    sellerId = (await db.seller.create({ data: { organizationId, name: 'Vendedora' } })).id;
    cashId = (await db.paymentMethod.create({ data: { organizationId, name: 'Efectivo', type: 'CASH' } })).id;
  }, 60_000);
  afterAll(async () => {
    await fixtures.cleanUp();
  });

  it('suma las compras sin contar las anuladas y trae los productos favoritos', async () => {
    const customerId = await newCustomer('Ana');
    await sell(customerId, [{ productId: rice, quantity: 4 }], '2026-03-01T15:00:00.000Z');
    await sell(customerId, [{ productId: rice, quantity: 2 }, { productId: oil, quantity: 1 }], '2026-04-10T15:00:00.000Z');
    const cancelled = await sell(customerId, [{ productId: oil, quantity: 9 }], '2026-05-20T15:00:00.000Z');
    await db.sale.update({ where: { id: cancelled.id }, data: { status: 'CANCELLED', cancelledAt: new Date() } });

    const res = await get(owner, STATISTICS, customerId);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      totalPurchases: 2,
      totalSpent: 23_000,
      averagePurchase: 11_500,
      lastPurchaseDate: '2026-04-10T15:00:00.000Z',
      favoriteProducts: [
        { productId: rice, productName: 'Arroz', totalQuantity: 6, totalSpent: 15_000 },
        { productId: oil, productName: 'Aceite', totalQuantity: 1, totalSpent: 8_000 },
      ],
    });
  });

  it('sin compras todo está en cero y no hay última compra', async () => {
    const res = await get(owner, STATISTICS, await newCustomer('Berta'));

    expect(res.body).toEqual({
      totalPurchases: 0,
      totalSpent: 0,
      averagePurchase: 0,
      lastPurchaseDate: null,
      favoriteProducts: [],
    });
  });

  it('el historial va de la venta más reciente a la más antigua, con las anuladas y las vencidas, por páginas', async () => {
    const customerId = await newCustomer('Carla');
    const old = await sell(customerId, [{ productId: rice, quantity: 1 }], '2026-01-05T15:00:00.000Z', {
      dueDate: '2999-01-15',
    });
    await db.sale.update({ where: { id: old.id }, data: { dueDate: new Date('2026-02-01T12:00:00.000Z') } });
    const paid = await sell(customerId, [{ productId: rice, quantity: 2 }], '2026-02-05T15:00:00.000Z');
    const cancelled = await sell(customerId, [{ productId: rice, quantity: 3 }], '2026-03-05T15:00:00.000Z');
    await db.sale.update({ where: { id: cancelled.id }, data: { status: 'CANCELLED', cancelledAt: new Date() } });

    const first = await get(owner, PURCHASES, customerId, { limit: 2 });

    expect(first.status).toBe(200);
    expect(first.body.data).toEqual([
      {
        id: cancelled.id,
        saleNumber: cancelled.saleNumber,
        status: 'CANCELLED',
        overdue: false,
        saleDate: '2026-03-05T15:00:00.000Z',
        total: 7_500,
      },
      expect.objectContaining({ id: paid.id, status: 'PAID', overdue: false, total: 5_000 }),
    ]);

    const second = await get(owner, PURCHASES, customerId, { limit: 2, cursor: first.body.pageInfo.nextCursor });

    expect(second.body.data).toEqual([expect.objectContaining({ id: old.id, status: 'CREDIT', overdue: true })]);
    expect(second.body.pageInfo.nextCursor).toBeNull();
  });

  it('el propietario también ve las de un cliente inactivo', async () => {
    const customerId = await newCustomer('Dora', { isActive: false });

    expect((await get(owner, STATISTICS, customerId)).status).toBe(200);
    expect((await get(owner, PURCHASES, customerId)).status).toBe(200);
  });

  it('el administrador recibe 403, como en la web', async () => {
    const customerId = await newCustomer('Elena');

    for (const path of [STATISTICS, PURCHASES]) {
      expect((await get(admin, path, customerId)).status).toBe(403);
    }
  });

  it('ni los de otra organización ni los eliminados existen (404)', async () => {
    const customerId = await newCustomer('Fany');
    const removed = await newCustomer('Gloria', { isDeleted: true, deletedAt: new Date() });

    for (const path of [STATISTICS, PURCHASES]) {
      for (const [cookie, id] of [[betaOwner, customerId], [owner, removed]] as const) {
        const res = await get(cookie, path, id);
        expect(res.status).toBe(404);
        expect(res.body.detail).toBe('Cliente no encontrado');
      }
    }
  });

  it('sin sesión responde 401 y con un id o un cursor inválidos, 422', async () => {
    for (const path of [STATISTICS, PURCHASES]) {
      const res = await request(app).get(path.replace('{id}', randomUUID()));
      assertMatchesContract(contract, res, 'get', path);
      expect(res.status).toBe(401);
      expect((await get(owner, path, 'x')).status).toBe(422);
    }
    expect((await get(owner, PURCHASES, await newCustomer('Hilda'), { cursor: 'nada' })).status).toBe(422);
  });
});
