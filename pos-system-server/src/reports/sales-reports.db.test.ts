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

const REPORTS = '/api/v1/reports/sales';
type Report = 'detailed' | 'by-product' | 'by-category' | 'by-payment-method' | 'by-seller';
const REPORTS_LIST: Report[] = ['detailed', 'by-product', 'by-category', 'by-payment-method', 'by-seller'];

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
const WEB_SALES_REPORTS = new URL('../../../pos-system-client/src/actions/reports/sales-reports.ts', import.meta.url).pathname;
type WebAction = (filters: unknown) => Promise<{ status: number; message: string; data: unknown }>;
type WebSalesReports = Record<'getSalesReport' | 'getSalesByProduct' | 'getSalesByCategory' | 'getSalesByPayment' | 'getSalesBySeller', WebAction>;
const WEB_ACTION: Record<Report, keyof WebSalesReports> = {
  detailed: 'getSalesReport',
  'by-product': 'getSalesByProduct',
  'by-category': 'getSalesByCategory',
  'by-payment-method': 'getSalesByPayment',
  'by-seller': 'getSalesBySeller',
};

/**
 * The five sales reports by HTTP (#359) against known sales, with every total
 * worked out by hand below. Days are business days of Bogotá (UTC-5): a sale
 * at 23:30 of the 14th is 04:30 UTC of the 15th and belongs to the 14th.
 *
 * Products: Cerveza (Bebidas, cost 400, price 1,000) and Pan (no category,
 * cost 100, price 500). Sales of alfa, `[day Bogotá] store seller: lines = total, payments`:
 *
 * - s1 [14th 23:30] centro Ana: 1 Cerveza = 1,000, Efectivo 1,000
 * - s2 [15th 00:05] centro Ana: 2 Cerveza + 1 Pan = 2,500, Efectivo 2,500
 * - s3 [15th 20:00] centro Beto: 4 Pan = 2,000, Tarjeta 2,000
 * - s4 [15th 12:00] norte Beto: 1 Cerveza = 1,000, Tarjeta 1,000
 * - s5 [15th 13:00] centro Ana: 5 Cerveza = 5,000, Efectivo — CANCELLED, never counts
 * - s6 [16th 10:00] centro Ana: 2 Pan = 1,000 on credit: Crédito 1,000 (debt, not
 *   money) and an abono of Efectivo 300 on the 17th 09:00
 *
 * Beta sells 9,999 on the 15th: never in alfa's reports.
 */
describe('reportes de ventas por HTTP (#359)', { timeout: 30_000 }, () => {
  const app = createApp();
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let beta: Tenant;
  let contract: OpenApiDocument;
  let owner: string;
  let admin: string;
  let betaOwner: string;
  const ids = {} as Record<'north' | 'ana' | 'beto' | 'cash' | 'card' | 'credit' | 'beer' | 'bread' | 'drinks', string>;

  const get = async (report: Report, query: Record<string, string>, cookie = owner) => {
    const res = await request(app).get(`${REPORTS}/${report}`).query(query).set({ cookie });
    assertMatchesContract(contract, res, 'get', `${REPORTS}/${report}`);
    return res;
  };
  const DAY_15 = { from: '2026-11-15', to: '2026-11-15' };
  const DAYS_14_16 = { from: '2026-11-14', to: '2026-11-16' };

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa-reportes');
    beta = await fixtures.createTenant('beta-reportes');
    owner = await signIn(app, alpha.owner.email);
    admin = await signIn(app, alpha.admin.email);
    betaOwner = await signIn(app, beta.owner.email);

    const organizationId = alpha.organization.id;
    ids.north = (await db.store.create({ data: { organizationId, name: 'Tienda norte', address: 'Calle 2' } })).id;
    ids.ana = (await db.seller.create({ data: { organizationId, name: 'Ana' } })).id;
    ids.beto = (await db.seller.create({ data: { organizationId, name: 'Beto' } })).id;
    const method = async (name: string, type: 'CASH' | 'CARD' | 'CREDIT') =>
      (await db.paymentMethod.create({ data: { organizationId, name, type } })).id;
    ids.cash = await method('Efectivo', 'CASH');
    ids.card = await method('Tarjeta', 'CARD');
    ids.credit = await method('Crédito', 'CREDIT');
    ids.drinks = (await db.category.create({ data: { organizationId, name: 'Bebidas' } })).id;
    ids.beer = (
      await db.product.create({
        data: { organizationId, name: 'Cerveza', categoryId: ids.drinks, costPrice: 400, salePrice: 1_000, currentStock: 100 },
      })
    ).id;
    ids.bread = (
      await db.product.create({ data: { organizationId, name: 'Pan', costPrice: 100, salePrice: 500, currentStock: 100 } })
    ).id;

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
      sellerId: string,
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
          sellerId,
          saleNumber: `R-${++n}`,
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
    await sell('2026-11-14T23:30:00-05:00', centro, ids.ana, [[ids.beer, 1, 1_000]], [[ids.cash, 1_000]]);
    await sell('2026-11-15T00:05:00-05:00', centro, ids.ana, [[ids.beer, 2, 1_000], [ids.bread, 1, 500]], [[ids.cash, 2_500]]);
    await sell('2026-11-15T20:00:00-05:00', centro, ids.beto, [[ids.bread, 4, 500]], [[ids.card, 2_000]]);
    await sell('2026-11-15T12:00:00-05:00', norte, ids.beto, [[ids.beer, 1, 1_000]], [[ids.card, 1_000]]);
    await sell('2026-11-15T13:00:00-05:00', centro, ids.ana, [[ids.beer, 5, 1_000]], [[ids.cash, 5_000]], 'CANCELLED');
    await sell(
      '2026-11-16T10:00:00-05:00',
      centro,
      ids.ana,
      [[ids.bread, 2, 500]],
      [[ids.credit, 1_000], [ids.cash, 300, '2026-11-17T09:00:00-05:00']],
      'PENDING',
    );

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
        saleDate: new Date('2026-11-15T12:00:00-05:00'),
        saleItems: { create: [{ productId: betaProduct.id, quantity: 1, unitPrice: 9_999, subtotal: 9_999 }] },
        salePayments: {
          create: [{ paymentMethodId: betaCash.id, shiftId: betaShift, amount: 9_999, paymentDate: new Date('2026-11-15T12:00:00-05:00') }],
        },
      },
    });
  }, 60_000);
  afterAll(async () => {
    await fixtures.cleanUp();
  });

  describe('detallado', () => {
    it('el 15 suma las ventas del día de Bogotá: no la de las 23:30 del 14 ni la anulada', async () => {
      const res = await get('detailed', DAY_15);

      expect(res.status).toBe(200);
      // s2 + s3 + s4: 2,500 + 2,000 + 1,000; cost 900 + 400 + 400; units 3 + 4 + 1.
      expect(res.body).toEqual({
        summary: {
          totalSales: 3,
          totalRevenue: 5_500,
          totalCost: 1_700,
          totalProfit: 3_800,
          profitMargin: 69.09,
          averageTicket: 1_833.33,
          totalItems: 8,
        },
        data: [
          { period: '2026-11-15', salesCount: 3, revenue: 5_500, cost: 1_700, profit: 3_800, profitMargin: 69.09, itemsSold: 8 },
        ],
      });
    });

    it('del 14 al 16 da una fila por día, con la venta a crédito incluida', async () => {
      const res = await get('detailed', DAYS_14_16);

      expect(res.body.summary).toMatchObject({ totalSales: 5, totalRevenue: 7_500, totalCost: 2_300, totalItems: 11 });
      expect(res.body.data).toEqual([
        { period: '2026-11-14', salesCount: 1, revenue: 1_000, cost: 400, profit: 600, profitMargin: 60, itemsSold: 1 },
        { period: '2026-11-15', salesCount: 3, revenue: 5_500, cost: 1_700, profit: 3_800, profitMargin: 69.09, itemsSold: 8 },
        { period: '2026-11-16', salesCount: 1, revenue: 1_000, cost: 200, profit: 800, profitMargin: 80, itemsSold: 2 },
      ]);
    });

    it('por semana agrupa de lunes a domingo: el sábado 14 y el domingo 15 con el lunes 9', async () => {
      const res = await get('detailed', { ...DAYS_14_16, period: 'week' });

      expect(res.body.data.map((row: { period: string; salesCount: number; revenue: number }) => [row.period, row.salesCount, row.revenue])).toEqual([
        ['2026-11-09', 4, 6_500],
        ['2026-11-16', 1, 1_000],
      ]);
    });

    it('por mes da una sola fila que empieza el 1', async () => {
      const res = await get('detailed', { ...DAYS_14_16, period: 'month' });

      expect(res.body.data).toEqual([
        { period: '2026-11-01', salesCount: 5, revenue: 7_500, cost: 2_300, profit: 5_200, profitMargin: 69.33, itemsSold: 11 },
      ]);
    });

    it('con la tienda solo cuenta las suyas', async () => {
      const centro = await get('detailed', { ...DAY_15, storeId: alpha.store.id });
      const norte = await get('detailed', { ...DAY_15, storeId: ids.north });

      expect(centro.body.summary).toMatchObject({ totalSales: 2, totalRevenue: 4_500, totalCost: 1_300, totalItems: 7 });
      expect(norte.body.summary).toMatchObject({ totalSales: 1, totalRevenue: 1_000, totalCost: 400, totalItems: 1 });
    });

    it('un día sin ventas da ceros, sin filas', async () => {
      const res = await get('detailed', { from: '2026-11-20', to: '2026-11-20' });

      expect(res.body).toEqual({
        summary: { totalSales: 0, totalRevenue: 0, totalCost: 0, totalProfit: 0, profitMargin: 0, averageTicket: 0, totalItems: 0 },
        data: [],
      });
    });
  });

  it('@pos/api-client lee el reporte por vendedor con sus filtros', async () => {
    const server = await listen(app);
    const api = createApiClient({ baseUrl: server.url, getCookie: () => owner });

    const report = await unwrap(
      api.GET('/api/v1/reports/sales/by-seller', { params: { query: { ...DAY_15, storeId: ids.north } } }),
    ).finally(server.close);

    expect(report.data.map((row) => [row.sellerName, row.totalRevenue])).toEqual([['Beto', 1_000]]);
  });

  describe('por producto', () => {
    it('suma unidades, total, costo y utilidad de cada producto, del que más vendió al que menos', async () => {
      const res = await get('by-product', DAYS_14_16);

      expect(res.status).toBe(200);
      // Cerveza: s1 1 + s2 2 + s4 1 = 4 → 4,000, cost 1,600. Pan: s2 1 + s3 4 + s6 2 = 7 → 3,500, cost 700.
      expect(res.body.data).toEqual([
        {
          productId: ids.beer,
          productName: 'Cerveza',
          quantity: 4,
          revenue: 4_000,
          cost: 1_600,
          profit: 2_400,
          profitMargin: 60,
          category: 'Bebidas',
          brand: null,
          unitMeasure: null,
          volume: null,
          alcoholGrade: null,
          size: null,
          color: null,
        },
        expect.objectContaining({ productId: ids.bread, productName: 'Pan', quantity: 7, revenue: 3_500, cost: 700, profit: 2_800, profitMargin: 80, category: null }),
      ]);
    });

    it('con la tienda norte solo la cerveza de s4', async () => {
      const res = await get('by-product', { ...DAYS_14_16, storeId: ids.north });

      expect(res.body.data).toEqual([expect.objectContaining({ productName: 'Cerveza', quantity: 1, revenue: 1_000 })]);
    });
  });

  describe('por categoría', () => {
    it('cuenta las ventas con la categoría, no las líneas, y su parte del total', async () => {
      const res = await get('by-category', DAYS_14_16);

      expect(res.status).toBe(200);
      // Bebidas in s1, s2, s4; sin categoría (Pan) in s2, s3, s6.
      expect(res.body.data).toEqual([
        { categoryId: ids.drinks, categoryName: 'Bebidas', salesCount: 3, revenue: 4_000, cost: 1_600, profit: 2_400, profitMargin: 60, percentage: 53.33 },
        { categoryId: null, categoryName: 'Sin categoría', salesCount: 3, revenue: 3_500, cost: 700, profit: 2_800, profitMargin: 80, percentage: 46.67 },
      ]);
    });

    it('un producto borrado después de venderse sigue contando', async () => {
      await db.product.update({ where: { id: ids.beer }, data: { isDeleted: true, deletedAt: new Date() } });
      try {
        const res = await get('by-category', { ...DAYS_14_16, categoryId: ids.drinks });

        expect(res.body.data).toEqual([expect.objectContaining({ categoryName: 'Bebidas', salesCount: 3, revenue: 4_000, percentage: 100 })]);
      } finally {
        await db.product.update({ where: { id: ids.beer }, data: { isDeleted: false, deletedAt: null } });
      }
    });
  });

  describe('por medio de pago', () => {
    it('cuenta cada pago el día en que se pagó y deja fuera el medio Crédito', async () => {
      const res = await get('by-payment-method', { from: '2026-11-14', to: '2026-11-17' });

      expect(res.status).toBe(200);
      // Efectivo: 1,000 (s1) + 2,500 (s2) + 300 (abono of s6 on the 17th). Tarjeta: 2,000 + 1,000.
      expect(res.body.data).toEqual([
        { paymentMethodId: ids.cash, paymentMethodName: 'Efectivo', paymentType: 'CASH', transactionCount: 3, totalAmount: 3_800, averageTicket: 1_266.67, percentage: 55.88 },
        { paymentMethodId: ids.card, paymentMethodName: 'Tarjeta', paymentType: 'CARD', transactionCount: 2, totalAmount: 3_000, averageTicket: 1_500, percentage: 44.12 },
      ]);
    });

    it('el abono del 17 no sale si el rango acaba el 16', async () => {
      const res = await get('by-payment-method', DAYS_14_16);

      expect(res.body.data.find((row: { paymentMethodName: string }) => row.paymentMethodName === 'Efectivo')).toMatchObject({
        transactionCount: 2,
        totalAmount: 3_500,
      });
    });

    it('con un medio de pago solo da ese', async () => {
      const res = await get('by-payment-method', { ...DAYS_14_16, paymentMethodId: ids.card });

      expect(res.body.data).toEqual([expect.objectContaining({ paymentMethodName: 'Tarjeta', totalAmount: 3_000, percentage: 100 })]);
    });
  });

  describe('por vendedor', () => {
    it('agrupa por el vendedor atribuido, del que más vendió al que menos', async () => {
      const res = await get('by-seller', DAYS_14_16);

      expect(res.status).toBe(200);
      // Ana: s1, s2, s6 = 1,000 + 2,500 + 1,000, units 1 + 3 + 2. Beto: s3, s4 = 2,000 + 1,000, units 4 + 1.
      expect(res.body.data).toEqual([
        { sellerId: ids.ana, sellerName: 'Ana', salesCount: 3, totalRevenue: 4_500, averageTicket: 1_500, totalItems: 6 },
        { sellerId: ids.beto, sellerName: 'Beto', salesCount: 2, totalRevenue: 3_000, averageTicket: 1_500, totalItems: 5 },
      ]);
    });

    it('con la tienda centro, Beto solo con s3', async () => {
      const res = await get('by-seller', { ...DAYS_14_16, storeId: alpha.store.id });

      expect(res.body.data).toEqual([
        expect.objectContaining({ sellerName: 'Ana', salesCount: 3, totalRevenue: 4_500 }),
        expect.objectContaining({ sellerName: 'Beto', salesCount: 1, totalRevenue: 2_000, totalItems: 4 }),
      ]);
    });
  });

  describe('permisos y aislamiento', () => {
    it.each(REPORTS_LIST)('%s: el administrador recibe 403', async (report) => {
      const res = await get(report, DAY_15, admin);

      expect(res.status).toBe(403);
    });

    it.each(REPORTS_LIST)('%s: sin sesión, 401', async (report) => {
      const res = await request(app).get(`${REPORTS}/${report}`).query(DAY_15);

      expect(res.status).toBe(401);
    });

    it('el propietario de otra organización no ve nada de alfa, ni filtrando por su tienda', async () => {
      const own = await get('detailed', DAY_15, betaOwner);
      const foreignStore = await get('by-seller', { ...DAY_15, storeId: alpha.store.id }, betaOwner);

      expect(own.body.summary).toMatchObject({ totalSales: 1, totalRevenue: 9_999 });
      expect(foreignStore.body.data).toEqual([]);
    });

    it('alfa no ve la venta de beta del mismo día', async () => {
      const res = await get('by-product', DAY_15);

      expect(res.body.data.map((row: { productName: string }) => row.productName).sort()).toEqual(['Cerveza', 'Pan']);
    });
  });

  describe('paridad con la web', () => {
    /** What the web's page sends: instants of the browser, any hour of the first and last day. */
    const webFilters = (from: string, to: string, storeId?: string) => ({
      dateRange: { startDate: new Date(`${from}T08:30:00-05:00`), endDate: new Date(`${to}T21:15:00-05:00`) },
      period: 'day',
      ...(storeId ? { storeId } : {}),
    });
    /** The API's JSON of the web's answer: its dates as text, without the instant of each period. */
    const asJson = (report: Report, data: unknown): unknown => {
      const json = JSON.parse(JSON.stringify(data)) as { data: Record<string, unknown>[] };
      if (report === 'detailed') json.data = json.data.map(({ date: _date, ...row }) => row);
      return report === 'detailed' ? json : { data: json };
    };

    it.each(REPORTS_LIST.flatMap((report) => [
      [report, '2026-11-14', '2026-11-17', undefined],
      [report, '2026-11-15', '2026-11-15', 'centro'],
    ] as const))('%s del %s al %s (tienda %s): la web y la API dan lo mismo', async (report, from, to, store) => {
      const storeId = store ? alpha.store.id : undefined;
      const api = await get(report, { from, to, ...(storeId ? { storeId } : {}) });
      const actions = (await import(/* @vite-ignore */ WEB_SALES_REPORTS)) as WebSalesReports;
      web.actor = { userId: alpha.owner.id, organizationId: alpha.organization.id, role: 'OWNER', storeId: null };
      const fromWeb = await runAsTenant(alpha.organization.id, () => actions[WEB_ACTION[report]](webFilters(from, to, storeId)));

      expect(api.status).toBe(200);
      expect(fromWeb.status).toBe(200);
      expect(asJson(report, fromWeb.data)).toEqual(api.body);
      expect(JSON.stringify(api.body)).not.toBe('{"data":[]}');
    });
  });

  describe('filtros inválidos', () => {
    it.each([
      ['sin rango', {}],
      ['con el inicio después del fin', { from: '2026-11-16', to: '2026-11-15' }],
      ['con una fecha mal escrita', { from: '15/11/2026', to: '2026-11-15' }],
      ['con una tienda que no es un id', { ...DAY_15, storeId: 'centro' }],
      ['con un periodo desconocido', { ...DAY_15, period: 'quarter' }],
      ['con más de 366 días', { from: '2025-01-01', to: '2026-01-03' }],
      ['con todas las ventas desde el 2000', { from: '2000-01-01', to: '2026-12-31' }],
      ['con un año anterior al 2000', { from: '1999-12-31', to: '2000-01-01' }],
      ['con un año posterior al 2100', { from: '9999-12-30', to: '9999-12-31' }],
    ])('%s responde 422', async (_case, query) => {
      const res = await get('detailed', query);

      expect(res.status).toBe(422);
      expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
    });

    it('el rango largo dice el tope y señala `to`', async () => {
      const res = await get('by-seller', { from: '2025-01-01', to: '2026-01-03' });

      expect(res.status).toBe(422);
      expect(res.body.errors).toEqual([{ field: 'to', message: expect.stringContaining('366 días') }]);
    });

    it.each(REPORTS_LIST)('%s: un año completo hacia atrás, con 29 de febrero, cabe (367 días)', async (report) => {
      const res = await get(report, { from: '2027-03-01', to: '2028-03-01' });

      expect(res.status).toBe(200);
    });

    it('los años 2000 y 2100 caben', async () => {
      expect((await get('by-product', { from: '2000-01-01', to: '2000-01-01' })).status).toBe(200);
      expect((await get('by-product', { from: '2100-12-31', to: '2100-12-31' })).status).toBe(200);
    });
  });
});
