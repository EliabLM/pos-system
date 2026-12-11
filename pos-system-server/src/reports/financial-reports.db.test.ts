import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApiClient, unwrap } from '@pos/api-client';
import type { Actor } from '@pos/core/actor-error';
import { runAsTenant } from '@pos/core/tenant';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Tenant } from '../test/fixtures.js';
import { listen } from '../test/listen.js';

const REPORTS = '/api/v1/reports/financial';
type Report = 'cash-flow' | 'profit-loss' | 'profitability';
const REPORTS_LIST: Report[] = ['cash-flow', 'profit-loss', 'profitability'];

/**
 * Web-API parity: the web's server actions run for real, with only the session
 * replaced (Next is not here) by the actor the test sets. A variable path, so
 * the typecheck of the API does not compile the web.
 */
const web = vi.hoisted(() => ({ actor: null as Actor | null }));
vi.mock('@/lib/auth/actor', () => ({
  requireActor: async () => {
    if (!web.actor) throw new Error('la prueba no puso el actor');
    return web.actor;
  },
  actorErrorResponse: () => null,
}));
const WEB_FINANCIAL_REPORTS = new URL('../../../pos-system-client/src/actions/reports/financial-reports.ts', import.meta.url).pathname;
type WebAction = (filters: unknown) => Promise<{ status: number; message: string; data: unknown }>;
const WEB_ACTION = {
  'cash-flow': 'getCashFlowReport',
  'profit-loss': 'getProfitLossReport',
  profitability: 'getProfitabilityReport',
} as const;
type WebFinancialReports = Record<(typeof WEB_ACTION)[Report], WebAction>;

/**
 * The three financial reports by HTTP (#360) against known sales, with every
 * total worked out by hand below. Days are business days of Bogotá (UTC-5): a
 * sale at 23:30 of November 1st is 04:30 UTC of the 2nd and belongs to the 1st.
 *
 * Products: Cerveza (Bebidas, cost 400, price 1,000), Pan (no category, cost
 * 100, price 500) and Ron (Licores, cost 4,000, price 5,000). Sales of alfa,
 * `[day Bogotá] store: lines = total, payments`:
 *
 * - s1 [Sun 1 23:30] centro: 1 Cerveza = 1,000, Efectivo 1,000
 * - s2 [Mon 2 00:05] centro: 2 Cerveza + 1 Pan = 2,500, Efectivo 2,500
 * - s3 [Mon 2 20:00] norte: 1 Ron = 5,000, Tarjeta 5,000
 * - s4 [Mon 2 13:00] centro: 5 Cerveza = 5,000, Efectivo — CANCELLED, never counts
 * - s5 [Tue 10 10:00] centro: 4 Pan = 2,000 on credit: Crédito 2,000 (debt, not
 *   money) and an abono of Efectivo 500 on Thu 12 09:00
 *
 * A purchase of 8,000 received on the 2nd: today's reports count no outflows.
 * Beta sells 9,999 on the 2nd: never in alfa's reports.
 */
describe('reportes financieros por HTTP (#360)', { timeout: 30_000 }, () => {
  const app = createApp();
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let beta: Tenant;
  let contract: OpenApiDocument;
  let owner: string;
  let admin: string;
  let betaOwner: string;
  const ids = {} as Record<'north' | 'beer' | 'bread' | 'rum' | 'drinks' | 'liquor', string>;

  const get = async (report: Report, query: Record<string, string>, cookie = owner) => {
    const res = await request(app).get(`${REPORTS}/${report}`).query(query).set({ cookie });
    assertMatchesContract(contract, res, 'get', `${REPORTS}/${report}`);
    return res;
  };
  const NOV_1_15 = { from: '2026-11-01', to: '2026-11-15' };

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa-financieros');
    beta = await fixtures.createTenant('beta-financieros');
    owner = await signIn(app, alpha.owner.email);
    admin = await signIn(app, alpha.admin.email);
    betaOwner = await signIn(app, beta.owner.email);

    const organizationId = alpha.organization.id;
    ids.north = (await db.store.create({ data: { organizationId, name: 'Tienda norte', address: 'Calle 2' } })).id;
    const seller = await db.seller.create({ data: { organizationId, name: 'Ana' } });
    const method = async (name: string, type: 'CASH' | 'CARD' | 'CREDIT') =>
      (await db.paymentMethod.create({ data: { organizationId, name, type } })).id;
    const cash = await method('Efectivo', 'CASH');
    const card = await method('Tarjeta', 'CARD');
    const credit = await method('Crédito', 'CREDIT');
    ids.drinks = (await db.category.create({ data: { organizationId, name: 'Bebidas' } })).id;
    ids.liquor = (await db.category.create({ data: { organizationId, name: 'Licores' } })).id;
    const product = async (name: string, costPrice: number, salePrice: number, categoryId: string | null) =>
      (await db.product.create({ data: { organizationId, name, categoryId, costPrice, salePrice, currentStock: 100 } })).id;
    ids.beer = await product('Cerveza', 400, 1_000, ids.drinks);
    ids.bread = await product('Pan', 100, 500, null);
    ids.rum = await product('Ron', 4_000, 5_000, ids.liquor);

    /** One open shift per person: the owner opens the second one. */
    const shiftIn = async (tenant: Tenant, storeId: string, openedById = tenant.admin.id) => {
      const register = await db.cashRegister.create({
        data: { organizationId: tenant.organization.id, storeId, name: `Caja ${storeId.slice(0, 4)}` },
      });
      return (
        await db.cashShift.create({
          data: { organizationId: tenant.organization.id, cashRegisterId: register.id, openedById, base: 0 },
        })
      ).id;
    };
    const centro = { storeId: alpha.store.id, shiftId: await shiftIn(alpha, alpha.store.id) };
    const norte = { storeId: ids.north, shiftId: await shiftIn(alpha, ids.north, alpha.owner.id) };

    let n = 0;
    const sell = async (
      at: string,
      where: { storeId: string; shiftId: string },
      lines: Array<[productId: string, quantity: number, price: number]>,
      payments: Array<[methodId: string, amount: number, paidAt?: string]>,
      status: 'PAID' | 'PENDING' | 'CANCELLED' = 'PAID',
    ) => {
      const total = lines.reduce((sum, [, quantity, price]) => sum + quantity * price, 0);
      await db.sale.create({
        data: {
          organizationId,
          ...where,
          userId: alpha.admin.id,
          sellerId: seller.id,
          saleNumber: `F-${++n}`,
          subtotal: total,
          total,
          status,
          saleDate: new Date(at),
          saleItems: {
            create: lines.map(([productId, quantity, unitPrice]) => ({
              productId,
              quantity,
              unitPrice,
              subtotal: quantity * unitPrice,
            })),
          },
          salePayments: {
            create: payments.map(([paymentMethodId, amount, paidAt]) => ({
              paymentMethodId,
              shiftId: where.shiftId,
              amount,
              paymentDate: new Date(paidAt ?? at),
            })),
          },
        },
      });
    };
    await sell('2026-11-01T23:30:00-05:00', centro, [[ids.beer, 1, 1_000]], [[cash, 1_000]]);
    await sell('2026-11-02T00:05:00-05:00', centro, [[ids.beer, 2, 1_000], [ids.bread, 1, 500]], [[cash, 2_500]]);
    await sell('2026-11-02T20:00:00-05:00', norte, [[ids.rum, 1, 5_000]], [[card, 5_000]]);
    await sell('2026-11-02T13:00:00-05:00', centro, [[ids.beer, 5, 1_000]], [[cash, 5_000]], 'CANCELLED');
    await sell(
      '2026-11-10T10:00:00-05:00',
      centro,
      [[ids.bread, 4, 500]],
      [[credit, 2_000], [cash, 500, '2026-11-12T09:00:00-05:00']],
      'PENDING',
    );

    const supplier = await db.supplier.create({ data: { organizationId, name: 'Proveedor' } });
    await db.purchase.create({
      data: {
        organizationId,
        supplierId: supplier.id,
        purchaseNumber: 'C-1',
        total: 8_000,
        status: 'RECEIVED',
        purchaseDate: new Date('2026-11-02T10:00:00-05:00'),
        receivedDate: new Date('2026-11-02T10:00:00-05:00'),
      },
    });

    // Beta, the same day.
    const betaId = beta.organization.id;
    const betaShift = await shiftIn(beta, beta.store.id);
    const betaSeller = await db.seller.create({ data: { organizationId: betaId, name: 'Beta' } });
    const betaCash = await db.paymentMethod.create({ data: { organizationId: betaId, name: 'Efectivo', type: 'CASH' } });
    const betaProduct = await db.product.create({
      data: { organizationId: betaId, name: 'Ajeno', costPrice: 1, salePrice: 9_999, currentStock: 10 },
    });
    await db.sale.create({
      data: {
        organizationId: betaId,
        storeId: beta.store.id,
        shiftId: betaShift,
        userId: beta.admin.id,
        sellerId: betaSeller.id,
        saleNumber: 'B-1',
        subtotal: 9_999,
        total: 9_999,
        saleDate: new Date('2026-11-02T12:00:00-05:00'),
        saleItems: { create: [{ productId: betaProduct.id, quantity: 1, unitPrice: 9_999, subtotal: 9_999 }] },
        salePayments: {
          create: [{ paymentMethodId: betaCash.id, shiftId: betaShift, amount: 9_999, paymentDate: new Date('2026-11-02T12:00:00-05:00') }],
        },
      },
    });
  }, 60_000);
  afterAll(async () => {
    await fixtures.cleanUp();
  });

  describe('flujo de caja', () => {
    it('suma lo cobrado por semana de su fecha de pago, sin el medio Crédito ni la anulada', async () => {
      const res = await get('cash-flow', NOV_1_15);

      expect(res.status).toBe(200);
      // Efectivo 1,000 + 2,500 + 500 (abono); Tarjeta 5,000. The purchase is not an outflow today.
      expect(res.body).toEqual({
        summary: {
          cashInflows: 9_000,
          cashOutflows: 0,
          netCashFlow: 9_000,
          cashByMethod: [
            { method: 'Tarjeta', amount: 5_000 },
            { method: 'Efectivo', amount: 4_000 },
          ],
        },
        data: [
          { period: '2026-10-26', inflows: 1_000, outflows: 0, net: 1_000 },
          { period: '2026-11-02', inflows: 7_500, outflows: 0, net: 7_500 },
          { period: '2026-11-09', inflows: 500, outflows: 0, net: 500 },
        ],
      });
    });

    it('hasta 8 días da una fila por día: las 23:30 del 1 son del 1', async () => {
      const res = await get('cash-flow', { from: '2026-11-01', to: '2026-11-08' });

      expect(res.body.data).toEqual([
        { period: '2026-11-01', inflows: 1_000, outflows: 0, net: 1_000 },
        { period: '2026-11-02', inflows: 7_500, outflows: 0, net: 7_500 },
      ]);
    });

    it('con la tienda solo cuenta sus cobros', async () => {
      const res = await get('cash-flow', { ...NOV_1_15, storeId: ids.north });

      expect(res.body.summary).toMatchObject({ cashInflows: 5_000, cashByMethod: [{ method: 'Tarjeta', amount: 5_000 }] });
    });
  });

  describe('pérdidas y ganancias', () => {
    it('resta a lo vendido el costo actual, con la venta a crédito y sin la anulada', async () => {
      const res = await get('profit-loss', NOV_1_15);

      expect(res.status).toBe(200);
      // Sold: 1,000 + 2,500 + 5,000 + 2,000. Cost: 400 + 900 + 4,000 + 400. No operating expenses today.
      expect(res.body).toEqual({
        summary: {
          totalRevenue: 10_500,
          costOfGoodsSold: 5_700,
          grossProfit: 4_800,
          grossMargin: 45.71,
          operatingExpenses: 0,
          netProfit: 4_800,
          netMargin: 45.71,
        },
        data: [
          { period: '2026-10-26', revenue: 1_000, cogs: 400, grossProfit: 600, netProfit: 600 },
          { period: '2026-11-02', revenue: 7_500, cogs: 4_900, grossProfit: 2_600, netProfit: 2_600 },
          { period: '2026-11-09', revenue: 2_000, cogs: 400, grossProfit: 1_600, netProfit: 1_600 },
        ],
      });
    });

    it('el 1 no incluye la venta de las 00:05 del 2', async () => {
      const res = await get('profit-loss', { from: '2026-11-01', to: '2026-11-01' });

      expect(res.body.summary).toMatchObject({ totalRevenue: 1_000, costOfGoodsSold: 400 });
    });

    it.each([
      ['2026-11-08', ['2026-11-01', '2026-11-02']],
      ['2026-11-09', ['2026-10-26', '2026-11-02']],
      ['2026-12-31', ['2026-10-26', '2026-11-02', '2026-11-09']],
      ['2027-01-01', ['2026-11-01']],
    ])('del 1 de noviembre al %s agrupa según el largo del rango', async (to, periods) => {
      const res = await get('profit-loss', { from: '2026-11-01', to });

      expect(res.body.data.map((row: { period: string }) => row.period)).toEqual(periods);
    });

    it('sin ventas da ceros, sin filas', async () => {
      const res = await get('profit-loss', { from: '2026-10-01', to: '2026-10-02' });

      expect(res.body).toEqual({
        summary: { totalRevenue: 0, costOfGoodsSold: 0, grossProfit: 0, grossMargin: 0, operatingExpenses: 0, netProfit: 0, netMargin: 0 },
        data: [],
      });
    });

    it('con la tienda solo cuenta sus ventas', async () => {
      const res = await get('profit-loss', { ...NOV_1_15, storeId: ids.north });

      expect(res.body.summary).toMatchObject({ totalRevenue: 5_000, costOfGoodsSold: 4_000, grossMargin: 20 });
    });
  });

  describe('rentabilidad', () => {
    it('da los productos por margen y las categorías por lo vendido', async () => {
      const res = await get('profitability', NOV_1_15);

      expect(res.status).toBe(200);
      // Pan 1 + 4 units; Cerveza 1 + 2; Ron 1. Average margin (80 + 60 + 20) / 3.
      expect(res.body).toEqual({
        byProduct: [
          { productId: ids.bread, productName: 'Pan', revenue: 2_500, cost: 500, profit: 2_000, margin: 80, units: 5 },
          { productId: ids.beer, productName: 'Cerveza', revenue: 3_000, cost: 1_200, profit: 1_800, margin: 60, units: 3 },
          { productId: ids.rum, productName: 'Ron', revenue: 5_000, cost: 4_000, profit: 1_000, margin: 20, units: 1 },
        ],
        byCategory: [
          { categoryId: ids.liquor, categoryName: 'Licores', revenue: 5_000, cost: 4_000, profit: 1_000, margin: 20 },
          { categoryId: ids.drinks, categoryName: 'Bebidas', revenue: 3_000, cost: 1_200, profit: 1_800, margin: 60 },
          { categoryId: null, categoryName: 'Sin Categoría', revenue: 2_500, cost: 500, profit: 2_000, margin: 80 },
        ],
        summary: { averageMargin: 53.33, topMarginProduct: 'Pan', topRevenueProduct: 'Ron' },
      });
    });

    it('con la tienda norte solo el ron', async () => {
      const res = await get('profitability', { ...NOV_1_15, storeId: ids.north });

      expect(res.body.byProduct.map((row: { productName: string }) => row.productName)).toEqual(['Ron']);
      expect(res.body.summary).toEqual({ averageMargin: 20, topMarginProduct: 'Ron', topRevenueProduct: 'Ron' });
    });

    it('sin ventas no hay producto destacado', async () => {
      const res = await get('profitability', { from: '2026-10-01', to: '2026-10-02' });

      expect(res.body).toEqual({
        byProduct: [],
        byCategory: [],
        summary: { averageMargin: 0, topMarginProduct: null, topRevenueProduct: null },
      });
    });
  });

  it('@pos/api-client lee el flujo de caja con sus filtros', async () => {
    const server = await listen(app);
    const api = createApiClient({ baseUrl: server.url, getCookie: () => owner });

    const report = await unwrap(
      api.GET('/api/v1/reports/financial/cash-flow', { params: { query: { ...NOV_1_15, storeId: ids.north } } }),
    ).finally(server.close);

    expect(report.summary.cashInflows).toBe(5_000);
  });

  describe('permisos, aislamiento y filtros', () => {
    it.each(REPORTS_LIST)('%s: el administrador recibe 403', async (report) => {
      expect((await get(report, NOV_1_15, admin)).status).toBe(403);
    });

    it.each(REPORTS_LIST)('%s: sin sesión, 401', async (report) => {
      expect((await request(app).get(`${REPORTS}/${report}`).query(NOV_1_15)).status).toBe(401);
    });

    it('el propietario de otra organización no ve nada de alfa, ni filtrando por su tienda', async () => {
      const own = await get('profit-loss', NOV_1_15, betaOwner);
      const query = { ...NOV_1_15, storeId: alpha.store.id };
      const cashFlow = await get('cash-flow', query, betaOwner);
      const profitLoss = await get('profit-loss', query, betaOwner);
      const profitability = await get('profitability', query, betaOwner);

      expect(own.body.summary).toMatchObject({ totalRevenue: 9_999 });
      expect(cashFlow.body.summary).toMatchObject({ cashInflows: 0, cashByMethod: [] });
      expect(profitLoss.body).toMatchObject({ summary: { totalRevenue: 0, costOfGoodsSold: 0 }, data: [] });
      expect(profitability.body).toMatchObject({ byProduct: [], byCategory: [] });
    });

    it.each(REPORTS_LIST)('%s: `to` 366 días después de `from` responde 200 y 367 responde 422', async (report) => {
      expect((await get(report, { from: '2025-01-01', to: '2026-01-02' })).status).toBe(200);
      expect((await get(report, { from: '2025-01-01', to: '2026-01-03' })).status).toBe(422);
    });

    it.each(REPORTS_LIST)('%s: sin rango, invertido o de más de 366 días responde 422', async (report) => {
      for (const query of [{}, { from: '2026-11-02', to: '2026-11-01' }, { from: '2025-01-01', to: '2026-01-03' }] as Record<string, string>[]) {
        const res = await get(report, query);

        expect(res.status).toBe(422);
        expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
      }
    });
  });

  describe('paridad con la web', () => {
    /** What the web's pages send: instants of the browser, any hour of the first and last day. */
    const webFilters = (from: string, to: string, storeId?: string) => ({
      startDate: new Date(`${from}T08:30:00-05:00`).toISOString(),
      endDate: new Date(`${to}T21:15:00-05:00`).toISOString(),
      ...(storeId ? { storeId } : {}),
    });

    it.each(REPORTS_LIST.flatMap((report) => [
      [report, '2026-11-01', '2026-11-15', undefined],
      [report, '2026-11-01', '2026-11-02', 'centro'],
    ] as const))('%s del %s al %s (tienda %s): la web y la API dan lo mismo', async (report, from, to, store) => {
      const storeId = store ? alpha.store.id : undefined;
      const api = await get(report, { from, to, ...(storeId ? { storeId } : {}) });
      const actions = (await import(/* @vite-ignore */ WEB_FINANCIAL_REPORTS)) as WebFinancialReports;
      web.actor = { userId: alpha.owner.id, organizationId: alpha.organization.id, role: 'OWNER', storeId: null };
      const fromWeb = await runAsTenant(alpha.organization.id, () => actions[WEB_ACTION[report]](webFilters(from, to, storeId)));

      expect(api.status).toBe(200);
      expect(fromWeb.status).toBe(200);
      expect(JSON.parse(JSON.stringify(fromWeb.data))).toEqual(api.body);
    });
  });
});
