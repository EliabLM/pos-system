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

const DASHBOARD = '/api/v1/dashboard';
type Section = 'kpis' | 'sales-by-period' | 'top-products' | 'cash-status' | 'stock-alerts';
const SECTIONS: Section[] = ['kpis', 'sales-by-period', 'top-products', 'cash-status', 'stock-alerts'];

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
const WEB_DASHBOARD = new URL('../../../pos-system-client/src/actions/dashboard/index.ts', import.meta.url).pathname;
type WebAction = (...args: unknown[]) => Promise<{ status: number; data: unknown }>;
type WebDashboard = Record<'getDashboardKPIs' | 'getSalesByPeriod' | 'getTopProducts' | 'getCashStatus' | 'getStockAlerts', WebAction>;

/** 23:45 of Sunday 15 November 2026 in Bogotá, already the 16th in UTC. */
const NOW = new Date('2026-11-15T23:45:00-05:00');

/**
 * The dashboard by HTTP (#362) against known sales, with every number worked
 * out by hand. "Today" is the 15th in Bogotá (UTC-5) and the clock is fixed.
 *
 * Sales of alfa, `[Bogotá] store: lines = total, payments`:
 *
 * - old [16 Oct 23:59] centro: 100 Cerveza = 100,000 (31 days ago: out of the 30-day average)
 * - s0  [17 Oct 00:00] norte: 19 Cerveza = 19,000 (first instant of those 30 days)
 * - s1  [13th 23:59] centro: 1 Arroz = 3,000, Efectivo
 * - s2  [14th 00:00] centro: 2 Cerveza = 2,000, Efectivo 2,000
 * - s3  [14th 23:30] norte: 1 Leche = 2,000, Tarjeta 2,000
 * - s4  [15th 00:00] centro: 3 Cerveza + 2 Pan = 4,000, Efectivo 4,000
 * - s5  [15th 12:00] norte: 6 Cerveza = 6,000, Tarjeta 6,000
 * - s6  [15th 23:30] centro: 1 Leche = 2,000 on credit, with an abono of Efectivo 500 at 23:40
 * - s7  [15th 13:00] centro: 10 Pan = 5,000 — CANCELLED, never counts
 * - s8  [16th 00:30] centro: 7 Cerveza = 7,000, Efectivo (tomorrow)
 *
 * Beta sells 9,999 today: never in alfa's dashboard.
 */
describe('dashboard por HTTP (#362)', { timeout: 30_000 }, () => {
  const app = createApp();
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let beta: Tenant;
  let contract: OpenApiDocument;
  let owner: string;
  let admin: string;
  let betaOwner: string;
  const ids = {} as Record<'north' | 'cash' | 'card' | 'beer', string>;

  const get = async (section: Section, query: Record<string, string> = {}, cookie = owner) => {
    const res = await request(app).get(`${DASHBOARD}/${section}`).query(query).set({ cookie });
    assertMatchesContract(contract, res, 'get', `${DASHBOARD}/${section}`);
    return res;
  };

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa-panel');
    beta = await fixtures.createTenant('beta-panel');
    owner = await signIn(app, alpha.owner.email);
    admin = await signIn(app, alpha.admin.email);
    betaOwner = await signIn(app, beta.owner.email);

    const organizationId = alpha.organization.id;
    ids.north = (await db.store.create({ data: { organizationId, name: 'Tienda norte', address: 'Calle 2' } })).id;
    const seller = (await db.seller.create({ data: { organizationId, name: 'Ana' } })).id;
    const method = async (name: string, type: 'CASH' | 'CARD') =>
      (await db.paymentMethod.create({ data: { organizationId, name, type } })).id;
    ids.cash = await method('Efectivo', 'CASH');
    ids.card = await method('Tarjeta', 'CARD');
    const drinks = (await db.category.create({ data: { organizationId, name: 'Bebidas' } })).id;
    const product = async (
      name: string,
      currentStock: number,
      minStock: number,
      rest: { categoryId?: string; image?: string; isActive?: boolean; isDeleted?: boolean } = {},
    ) =>
      (
        await db.product.create({
          data: { organizationId, name, costPrice: 1, salePrice: 1_000, currentStock, minStock, ...rest },
        })
      ).id;
    const beer = await product('Cerveza', 4, 10, { categoryId: drinks, image: '/api/images/cerveza.webp' });
    const bread = await product('Pan', 1, 10);
    const milk = await product('Leche', 8, 10);
    const rice = await product('Arroz', 50, 10);
    ids.beer = beer;
    // The edges of the alert rules.
    await product('Sal', 0, 0);
    await product('Huevos', 2, 10); // exactly 20 %
    await product('Queso', 5, 10); // exactly 50 %
    await product('Café', 10, 10); // at its minimum
    await product('Descontinuado', 0, 5, { isActive: false });
    await product('Borrado', 0, 5, { isDeleted: true });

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
          sellerId: seller,
          saleNumber: `D-${++n}`,
          subtotal: total,
          total,
          status,
          saleDate: new Date(`${at}-05:00`),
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
              paymentDate: new Date(`${paidAt ?? at}-05:00`),
            })),
          },
        },
      });
    };
    await sell('2026-10-16T23:59:00', centro, [[beer, 100, 1_000]], []);
    await sell('2026-10-17T00:00:00', norte, [[beer, 19, 1_000]], []);
    await sell('2026-11-13T23:59:00', centro, [[rice, 1, 3_000]], [[ids.cash, 3_000]]);
    await sell('2026-11-14T00:00:00', centro, [[beer, 2, 1_000]], [[ids.cash, 2_000]]);
    await sell('2026-11-14T23:30:00', norte, [[milk, 1, 2_000]], [[ids.card, 2_000]]);
    await sell('2026-11-15T00:00:00', centro, [[beer, 3, 1_000], [bread, 2, 500]], [[ids.cash, 4_000]]);
    await sell('2026-11-15T12:00:00', norte, [[beer, 6, 1_000]], [[ids.card, 6_000]]);
    await sell('2026-11-15T23:30:00', centro, [[milk, 1, 2_000]], [[ids.cash, 500, '2026-11-15T23:40:00']], 'PENDING');
    await sell('2026-11-15T13:00:00', centro, [[bread, 10, 500]], [[ids.cash, 5_000]], 'CANCELLED');
    await sell('2026-11-16T00:30:00', centro, [[beer, 7, 1_000]], [[ids.cash, 7_000]]);

    // Beta, today.
    const betaId = beta.organization.id;
    const betaShift = await shiftIn(beta, beta.store.id);
    const betaSeller = await db.seller.create({ data: { organizationId: betaId, name: 'Beta' } });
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
      },
    });
  }, 120_000);
  afterAll(async () => {
    vi.useRealTimers();
    await fixtures.cleanUp();
  });

  it('@pos/api-client lee las alertas de stock de una tienda', async () => {
    const server = await listen(app);
    const api = createApiClient({ baseUrl: server.url, getCookie: () => owner });

    const alerts = await unwrap(
      api.GET('/api/v1/dashboard/stock-alerts', { params: { query: { storeId: ids.north } } }),
    ).finally(server.close);

    // norte sold 19 Cerveza in the 30 days, plus 6 today: 4 / (25/30) = 5 days.
    expect(alerts.data.find((alert) => alert.productName === 'Cerveza')?.daysUntilStockout).toBe(5);
  });

  describe('permisos y aislamiento', () => {
    it.each(SECTIONS)('%s: sin sesión, 401', async (section) => {
      const res = await request(app).get(`${DASHBOARD}/${section}`);

      expect(res.status).toBe(401);
    });

    it.each(SECTIONS)('%s: un administrador sin tienda recibe 403, aunque pida una', async (section) => {
      const membership = { userId: alpha.admin.id, organizationId: alpha.organization.id };
      await db.membership.updateMany({ where: membership, data: { defaultStoreId: null } });
      try {
        const res = await get(section, { storeId: alpha.store.id }, admin);

        expect(res.status).toBe(403);
        expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
        expect(res.body.detail).toContain('No tienes una tienda asignada');
      } finally {
        await db.membership.updateMany({ where: membership, data: { defaultStoreId: alpha.store.id } });
      }
    });

    it('otra organización no ve nada de alfa, ni pidiendo su tienda', async () => {
      const foreign = { storeId: alpha.store.id };

      expect((await get('kpis', foreign, betaOwner)).body.today).toEqual({ revenue: 0, salesCount: 0, averageTicket: 0 });
      const chart = await get('sales-by-period', foreign, betaOwner);
      expect(chart.body.data.every((row: { salesCount: number }) => row.salesCount === 0)).toBe(true);
      expect((await get('top-products', foreign, betaOwner)).body.data).toEqual([]);
      expect((await get('cash-status', foreign, betaOwner)).body.data).toEqual([]);
      expect((await get('stock-alerts', foreign, betaOwner)).body.data).toEqual([]);
    });

    it('cada organización ve solo sus productos vendidos', async () => {
      const res = await get('top-products', { period: 'today' }, betaOwner);

      expect(res.body.data.map((row: { productName: string }) => row.productName)).toEqual(['Ajeno']);
    });
  });

  describe('filtros inválidos', () => {
    it.each([
      ['kpis', { storeId: 'centro' }],
      ['stock-alerts', { storeId: 'centro' }],
      ['sales-by-period', { period: 'quarter' }],
      ['sales-by-period', { date: '15/11/2026' }],
      ['sales-by-period', { date: '9999-12-31' }],
      ['top-products', { period: 'decade' }],
      ['top-products', { limit: '0' }],
      ['top-products', { limit: '101' }],
      ['cash-status', { date: '2026-02-30' }],
    ] as const)('%s con %o responde 422', async (section, query) => {
      const res = await get(section, query);

      expect(res.status).toBe(422);
      expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
    });
  });

  describe('paridad con la web', () => {
    type Rows = { data: Record<string, unknown>[] };
    /** What each web action should answer, written from the API's response. */
    const asWeb: Record<Section, (body: never) => unknown> = {
      kpis: ({ today, change }: { today: Record<string, number>; change: Record<string, number> }) => ({
        totalSales: today.revenue,
        totalRevenue: today.revenue,
        totalTransactions: today.salesCount,
        averageTicket: today.averageTicket,
        salesChange: change.revenue,
        transactionsChange: change.salesCount,
        averageTicketChange: change.averageTicket,
      }),
      'sales-by-period': ({ data }: Rows) =>
        data.map(({ period, revenue, salesCount, averageTicket }) => ({
          date: period,
          sales: revenue,
          transactions: salesCount,
          averageTicket,
        })),
      'top-products': ({ data }: Rows) => data.map(withoutEmpty),
      'cash-status': ({ data }: Rows) => data,
      'stock-alerts': ({ data }: Rows) => data.map(withoutEmpty),
    };
    /** The web leaves out what the API sends as null, and keeps the stored image path. */
    const withoutEmpty = (row: Record<string, unknown>) =>
      Object.fromEntries(
        Object.entries(row)
          .filter(([key, value]) => value !== null || !['categoryName', 'brandName', 'daysUntilStockout'].includes(key))
          .map(([key, value]) => [key, key === 'productImage' && value ? new URL(String(value)).pathname : value]),
      );
    const call: Record<Section, (actions: WebDashboard, storeId: string | undefined) => ReturnType<WebAction>> = {
      kpis: (actions, storeId) => actions.getDashboardKPIs(storeId),
      'sales-by-period': (actions, storeId) => actions.getSalesByPeriod('week', storeId),
      'top-products': (actions, storeId) => actions.getTopProducts('week', storeId, 10),
      'cash-status': (actions, storeId) => actions.getCashStatus(storeId, '2026-11-15'),
      'stock-alerts': (actions, storeId) => actions.getStockAlerts(storeId),
    };

    it.each(SECTIONS.flatMap((section) => [[section, 'OWNER'], [section, 'ADMIN']] as const))(
      '%s como %s: la web y la API dan lo mismo',
      async (section, role) => {
        const api = await get(section, {}, role === 'OWNER' ? owner : admin);
        const actions = (await import(/* @vite-ignore */ WEB_DASHBOARD)) as WebDashboard;
        const organizationId = alpha.organization.id;
        web.actor =
          role === 'OWNER'
            ? { userId: alpha.owner.id, organizationId, role, storeId: null }
            : { userId: alpha.admin.id, organizationId, role, storeId: alpha.store.id };
        const fromWeb = await runAsTenant(organizationId, () => call[section](actions, undefined));

        expect(api.status).toBe(200);
        expect(fromWeb.status).toBe(200);
        expect(JSON.parse(JSON.stringify(fromWeb.data))).toEqual(asWeb[section](api.body as never));
      },
    );
  });

  describe('caja por medio de pago', () => {
    it('hoy: lo cobrado por cada medio, con el abono y sin la venta anulada', async () => {
      const res = await get('cash-status');

      expect(res.status).toBe(200);
      // Efectivo: s4 4,000 + the abono 500. Tarjeta: s5 6,000. 10,500 in all.
      expect(res.body).toEqual({
        date: '2026-11-15',
        data: [
          { paymentMethodId: ids.card, paymentMethodName: 'Tarjeta', paymentType: 'CARD', totalAmount: 6_000, transactionCount: 1, percentageOfTotal: 57.14, averageTransactionAmount: 6_000 },
          { paymentMethodId: ids.cash, paymentMethodName: 'Efectivo', paymentType: 'CASH', totalAmount: 4_500, transactionCount: 2, percentageOfTotal: 42.86, averageTransactionAmount: 2_250 },
        ],
      });
    });

    it('con `date`, ese día de Bogotá', async () => {
      const res = await get('cash-status', { date: '2026-11-14' });

      expect(res.body.date).toBe('2026-11-14');
      expect(res.body.data.map((row: { paymentMethodName: string; totalAmount: number }) => [row.paymentMethodName, row.totalAmount])).toEqual([
        ['Efectivo', 2_000],
        ['Tarjeta', 2_000],
      ]);
    });

    it('el administrador solo con lo cobrado en su tienda', async () => {
      const res = await get('cash-status', { storeId: ids.north }, admin);

      expect(res.body.data).toEqual([expect.objectContaining({ paymentMethodName: 'Efectivo', totalAmount: 4_500, percentageOfTotal: 100 })]);
    });

    it('un día sin pagos da una lista vacía', async () => {
      expect((await get('cash-status', { date: '2026-11-01' })).body.data).toEqual([]);
    });
  });

  describe('alertas de stock', () => {
    type Alert = { productName: string; severity: string; daysUntilStockout: number | null; dailySalesAverage: number };
    const summary = (alerts: Alert[]) =>
      alerts.map((a) => [a.productName, a.severity, a.dailySalesAverage, a.daysUntilStockout]);

    it('los productos en su mínimo o por debajo, lo más grave primero, con la media de 30 días y los días que quedan', async () => {
      const res = await get('stock-alerts');

      expect(res.status).toBe(200);
      // 30 days: 17 October to today. Cerveza: 19 + 2 + 3 + 6 = 30 units (not the
      // 100 of the 16th) → 1 a day → 4 days. Pan: 2 (not the cancelled 10) →
      // 1 unit / (2/30) = 15 days. Leche: 2 → 8 / (2/30) = 120 days.
      expect(summary(res.body.data)).toEqual([
        ['Sal', 'critical', 0, null],
        ['Pan', 'critical', 0.07, 15],
        ['Huevos', 'warning', 0, null],
        ['Cerveza', 'warning', 1, 4],
        ['Queso', 'info', 0, null],
        ['Leche', 'info', 0.07, 120],
        ['Café', 'info', 0, null],
      ]);
      expect(res.body.data[3]).toEqual({
        productId: ids.beer,
        productName: 'Cerveza',
        productImage: expect.stringMatching(/\/api\/images\/cerveza\.webp$/),
        currentStock: 4,
        minStock: 10,
        stockDifference: -6,
        percentageRemaining: 40,
        severity: 'warning',
        dailySalesAverage: 1,
        daysUntilStockout: 4,
        categoryName: 'Bebidas',
        brandName: null,
        sku: null,
        barcode: null,
      });
    });

    it('el administrador calcula la media solo con las ventas de su tienda', async () => {
      const res = await get('stock-alerts', { storeId: ids.north }, admin);

      // centro sold 5 Cerveza → 4 / (5/30) = 24 days; 1 Leche → 240.
      const byName = new Map(res.body.data.map((a: Alert) => [a.productName, a]));
      expect(byName.get('Cerveza')).toMatchObject({ dailySalesAverage: 0.17, daysUntilStockout: 24 });
      expect(byName.get('Leche')).toMatchObject({ dailySalesAverage: 0.03, daysUntilStockout: 240 });
    });

    it('con más de 50 alertas no se pierde una crítica por tener más unidades que las leves', async () => {
      const gamma = await fixtures.createTenant('gama-panel');
      const organizationId = gamma.organization.id;
      await db.product.createMany({
        data: [
          ...Array.from({ length: 50 }, (_, i) => ({ organizationId, name: `Justo ${i}`, costPrice: 1, salePrice: 2, currentStock: 1, minStock: 1 })),
          // 5 % of its minimum: the most urgent, with more units than the others.
          { organizationId, name: 'Urgente', costPrice: 1, salePrice: 2, currentStock: 5, minStock: 100 },
        ],
      });

      const res = await get('stock-alerts', {}, await signIn(app, gamma.owner.email));

      expect(res.body.data).toHaveLength(50);
      expect(res.body.data[0]).toMatchObject({ productName: 'Urgente', severity: 'critical' });
    });
  });

  describe('indicadores', () => {
    it('compara hoy con ayer en días de Bogotá: ni la anulada ni la de mañana', async () => {
      const res = await get('kpis');

      expect(res.status).toBe(200);
      // Today: s4 + s5 + s6 = 12,000 in 3 sales. Yesterday: s2 + s3 = 4,000 in 2.
      expect(res.body).toEqual({
        date: '2026-11-15',
        today: { revenue: 12_000, salesCount: 3, averageTicket: 4_000 },
        yesterday: { revenue: 4_000, salesCount: 2, averageTicket: 2_000 },
        change: { revenue: 200, salesCount: 50, averageTicket: 100 },
      });
    });

    it('el propietario puede elegir una tienda', async () => {
      const res = await get('kpis', { storeId: ids.north });

      expect(res.body).toMatchObject({
        today: { revenue: 6_000, salesCount: 1, averageTicket: 6_000 },
        yesterday: { revenue: 2_000, salesCount: 1, averageTicket: 2_000 },
        change: { revenue: 200, salesCount: 0, averageTicket: 200 },
      });
    });

    it('el administrador recibe solo su tienda, aunque pida otra', async () => {
      const own = await get('kpis', {}, admin);
      const other = await get('kpis', { storeId: ids.north }, admin);

      expect(own.status).toBe(200);
      expect(own.body).toMatchObject({
        today: { revenue: 6_000, salesCount: 2, averageTicket: 3_000 },
        yesterday: { revenue: 2_000, salesCount: 1, averageTicket: 2_000 },
        change: { revenue: 200, salesCount: 100, averageTicket: 50 },
      });
      expect(other.body).toEqual(own.body);
    });

    it('sin ventas ayer el cambio es 100 %', async () => {
      const res = await get('kpis', {}, betaOwner);

      expect(res.body).toMatchObject({
        today: { revenue: 9_999, salesCount: 1 },
        yesterday: { revenue: 0, salesCount: 0, averageTicket: 0 },
        change: { revenue: 100, salesCount: 100, averageTicket: 100 },
      });
    });
  });

  describe('ventas por periodo', () => {
    type Row = { period: string; revenue: number; salesCount: number; averageTicket: number };
    const withSales = (rows: Row[]) => rows.filter((row) => row.salesCount > 0).map((row) => [row.period, row.revenue, row.salesCount]);

    it('la semana trae hoy y los 7 días anteriores, también los que no vendieron', async () => {
      const res = await get('sales-by-period', { period: 'week' });

      expect(res.status).toBe(200);
      expect(res.body.data.map((row: Row) => row.period)).toEqual([
        '2026-11-08', '2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13', '2026-11-14', '2026-11-15',
      ]);
      expect(res.body.data[0]).toEqual({ period: '2026-11-08', revenue: 0, salesCount: 0, averageTicket: 0 });
      expect(res.body.data[7]).toEqual({ period: '2026-11-15', revenue: 12_000, salesCount: 3, averageTicket: 4_000 });
      expect(withSales(res.body.data)).toEqual([
        ['2026-11-13', 3_000, 1],
        ['2026-11-14', 4_000, 2],
        ['2026-11-15', 12_000, 3],
      ]);
    });

    it('el día son las últimas 24 horas, hora por hora de Bogotá', async () => {
      const res = await get('sales-by-period', { period: 'day' });

      // From 23:45 of the 14th: s3, at 23:30, is already out.
      expect(res.body.data).toHaveLength(25);
      expect(res.body.data[0]).toMatchObject({ period: '2026-11-14 23:00', salesCount: 0 });
      expect(res.body.data[24].period).toBe('2026-11-15 23:00');
      expect(withSales(res.body.data)).toEqual([
        ['2026-11-15 00:00', 4_000, 1],
        ['2026-11-15 12:00', 6_000, 1],
        ['2026-11-15 23:00', 2_000, 1],
      ]);
    });

    it('con `date` la semana termina ese día de Bogotá, no el anterior', async () => {
      const res = await get('sales-by-period', { period: 'week', date: '2026-11-14' });

      expect(res.body.data.at(-1)).toMatchObject({ period: '2026-11-14', revenue: 4_000, salesCount: 2 });
      expect(res.body.data[0].period).toBe('2026-11-07');
    });

    it('con `date` de un día pasado, sus 24 horas', async () => {
      const res = await get('sales-by-period', { period: 'day', date: '2026-11-14' });

      expect(res.body.data).toHaveLength(24);
      expect(res.body.data[0].period).toBe('2026-11-14 00:00');
      expect(withSales(res.body.data)).toEqual([
        ['2026-11-14 00:00', 2_000, 1],
        ['2026-11-14 23:00', 2_000, 1],
      ]);
    });

    it('el mes trae 31 días', async () => {
      const res = await get('sales-by-period', { period: 'month' });

      expect(res.body.data).toHaveLength(31);
      expect(res.body.data[0].period).toBe('2026-10-16');
      expect(withSales(res.body.data).slice(0, 2)).toEqual([
        ['2026-10-16', 100_000, 1],
        ['2026-10-17', 19_000, 1],
      ]);
    });

    it('el año agrupa por mes, 13 meses con el actual', async () => {
      const res = await get('sales-by-period', { period: 'year' });

      expect(res.body.data).toHaveLength(13);
      expect(res.body.data[0].period).toBe('2025-11-01');
      expect(withSales(res.body.data)).toEqual([
        ['2026-10-01', 119_000, 2],
        // s1 to s6: 3,000 + 4,000 + 12,000.
        ['2026-11-01', 19_000, 6],
      ]);
    });

    it('el administrador solo ve las ventas de su tienda', async () => {
      const res = await get('sales-by-period', { period: 'week', storeId: ids.north }, admin);

      expect(withSales(res.body.data)).toEqual([
        ['2026-11-13', 3_000, 1],
        ['2026-11-14', 2_000, 1],
        ['2026-11-15', 6_000, 2],
      ]);
    });
  });

  describe('productos más vendidos', () => {
    it('hoy: unidades, total, ventas y parte de cada uno, del que más vendió al que menos', async () => {
      const res = await get('top-products', { period: 'today' });

      expect(res.status).toBe(200);
      // Cerveza s4 3 + s5 6; Leche s6; Pan s4 (s7 is cancelled). 12,000 in all.
      expect(res.body.data).toEqual([
        {
          productId: ids.beer,
          productName: 'Cerveza',
          productImage: expect.stringMatching(/^https?:\/\/.+\/api\/images\/cerveza\.webp$/),
          quantitySold: 9,
          totalRevenue: 9_000,
          numberOfSales: 2,
          percentageOfTotal: 75,
          categoryName: 'Bebidas',
          brandName: null,
          currentStock: 4,
        },
        expect.objectContaining({ productName: 'Leche', quantitySold: 1, totalRevenue: 2_000, percentageOfTotal: 16.67, productImage: null }),
        expect.objectContaining({ productName: 'Pan', quantitySold: 2, totalRevenue: 1_000, percentageOfTotal: 8.33 }),
      ]);
    });

    it('la semana con límite 2: la parte sigue siendo sobre todo lo vendido', async () => {
      const res = await get('top-products', { period: 'week', limit: '2' });

      // Cerveza 11,000 and Leche 4,000 of 19,000.
      expect(res.body.data.map((row: { productName: string; totalRevenue: number; percentageOfTotal: number }) => [row.productName, row.totalRevenue, row.percentageOfTotal])).toEqual([
        ['Cerveza', 11_000, 57.89],
        ['Leche', 4_000, 21.05],
      ]);
    });

    it('sin `period`, la semana', async () => {
      const res = await get('top-products');

      expect(res.body).toEqual((await get('top-products', { period: 'week' })).body);
    });

    it('el administrador solo con su tienda', async () => {
      const res = await get('top-products', { period: 'today', storeId: ids.north }, admin);

      expect(res.body.data.map((row: { productName: string; percentageOfTotal: number }) => [row.productName, row.percentageOfTotal])).toEqual([
        ['Cerveza', 50],
        ['Leche', 33.33],
        ['Pan', 16.67],
      ]);
    });
  });
});
