import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Member, type Tenant } from '../test/fixtures.js';

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date());
const TODAY = { from: today, to: today };

interface ProductRow {
  productId: string;
  units: number;
  revenue: number;
  cost: number;
}

describe('cada venta guarda el costo de sus productos (#597)', { timeout: 30_000 }, () => {
  const app = createApp({ webUrl: 'https://pos.example.test' });
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let contract: OpenApiDocument;
  let cash: string;
  let seller: string;
  const cookies = new Map<string, string>();

  const as = async (member: Member) => {
    const cached = cookies.get(member.email);
    if (cached) return cached;
    const cookie = await signIn(app, member.email);
    cookies.set(member.email, cookie);
    return cookie;
  };

  const product = async (name: string, costPrice: number, currentStock = 100) =>
    (
      await db.product.create({
        data: { organizationId: alpha.organization.id, name, costPrice, salePrice: 5_000, currentStock },
      })
    ).id;

  const openShift = async (member: Member) => {
    const caja = await db.cashRegister.create({
      data: { organizationId: alpha.organization.id, storeId: alpha.store.id, name: `Caja ${member.email}` },
    });
    const res = await request(app)
      .post('/api/v1/shifts')
      .set('cookie', await as(member))
      .set('idempotency-key', randomUUID())
      .send({ cashRegisterId: caja.id, base: 0 });
    if (res.status !== 201) throw new Error(`open ${res.status}: ${res.text}`);
  };

  const saleBody = (productId: string, quantity: number, extra: Record<string, unknown> = {}) => ({
    sellerId: seller,
    status: 'PAID',
    items: [{ productId, quantity }],
    payments: [{ paymentMethodId: cash, amount: quantity * 5_000 }],
    ...extra,
  });

  const post = async (member: Member, path: string, body: object = {}) => {
    const res = await request(app)
      .post(`/api/v1${path}`)
      .set('cookie', await as(member))
      .set('idempotency-key', randomUUID())
      .send(body);
    if (res.status >= 300) throw new Error(`${path} ${res.status}: ${res.text}`);
    return res.body as { id: string };
  };

  const editCost = async (productId: string, costPrice: number) => {
    const res = await request(app)
      .patch(`/api/v1/products/${productId}`)
      .set('cookie', await as(alpha.owner))
      .send({ costPrice });
    expect(res.status).toBe(200);
  };

  const report = async (name: 'profit-loss' | 'profitability') => {
    const path = `/api/v1/reports/financial/${name}`;
    const res = await request(app).get(path).query(TODAY).set('cookie', await as(alpha.owner));
    assertMatchesContract(contract, res, 'get', path);
    expect(res.status).toBe(200);
    return res.body;
  };

  const soldOf = async (productId: string) =>
    ((await report('profitability')).byProduct as ProductRow[]).find((row) => row.productId === productId);

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa-costo-venta');
    const organizationId = alpha.organization.id;
    cash = (await db.paymentMethod.create({ data: { organizationId, name: 'Efectivo', type: 'CASH' } })).id;
    seller = (await db.seller.create({ data: { organizationId, name: 'Vendedora' } })).id;
    await openShift(alpha.admin);
    await openShift(alpha.owner);
  });

  afterAll(async () => {
    await fixtures.cleanUp();
  });

  it('una venta desde la app guarda el costo de ese momento; editarlo después no cambia la ganancia y anularla la saca', async () => {
    const rice = await product('Arroz', 1_234.56);
    const sale = await post(alpha.admin, '/sales', saleBody(rice, 3));
    const profitLoss = await report('profit-loss');

    await editCost(rice, 2_000);

    expect(await soldOf(rice)).toMatchObject({ units: 3, revenue: 15_000, cost: 3_703.68 });
    expect(await report('profit-loss')).toEqual(profitLoss);
    expect(profitLoss.summary).toMatchObject({ totalRevenue: 15_000, costOfGoodsSold: 3_703.68, grossProfit: 11_296.32 });

    await post(alpha.admin, `/sales/${sale.id}/cancel`, { reason: 'Cliente devolvió todo' });

    expect(await soldOf(rice)).toBeUndefined();
    expect((await report('profit-loss')).summary).toMatchObject({ totalRevenue: 0, costOfGoodsSold: 0, grossProfit: 0 });
  });

  it('la venta del propietario sin stock guarda el costo del producto', async () => {
    const oil = await product('Aceite', 700.1, 0);

    await post(alpha.owner, '/sales', saleBody(oil, 2, { approveWithoutStock: true }));
    await editCost(oil, 9_000);

    expect(await soldOf(oil)).toMatchObject({ units: 2, cost: 1_400.2 });
  });

  it('una venta sin stock aprobada guarda el costo del momento en que se aprueba, no el de cuando se envió', async () => {
    const salt = await product('Sal', 500, 0);
    const pending = await post(alpha.admin, '/pending-sales', saleBody(salt, 4));

    await editCost(salt, 650.25);
    await post(alpha.owner, `/pending-sales/${pending.id}/approve`);
    await editCost(salt, 1_000);

    expect(await soldOf(salt)).toMatchObject({ units: 4, cost: 2_601 });
  });
});
