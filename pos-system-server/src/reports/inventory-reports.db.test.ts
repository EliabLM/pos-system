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

const REPORTS = '/api/v1/reports/inventory';
type Report = 'stock-status' | 'valuation' | 'rotation' | 'movements';
const REPORTS_LIST: Report[] = ['stock-status', 'valuation', 'rotation', 'movements'];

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
const WEB_INVENTORY_REPORTS = new URL('../../../pos-system-client/src/actions/reports/inventory-reports.ts', import.meta.url).pathname;
type WebAction = (filters: unknown) => Promise<{ status: number; message: string; data: unknown }>;
const WEB_ACTION = {
  'stock-status': 'getStockStatusReport',
  valuation: 'getInventoryValuationReport',
  rotation: 'getInventoryRotationReport',
  movements: 'getStockMovementsReport',
} as const;
type WebInventoryReports = Record<(typeof WEB_ACTION)[Report], WebAction>;

/**
 * The four inventory reports by HTTP (#360) against known products, sales and
 * stock movements, with every total worked out by hand below.
 *
 * Active products of alfa (`cost × stock = value`, minimum):
 *
 * | Product | Category | Brand   | Cost    | Stock | Min | Value | Status |
 * |---------|----------|---------|---------|-------|-----|-------|--------|
 * | Agua    | —        | —       | 10      | 99    | 0   | 990   | OK     |
 * | Cerveza | Bebidas  | Bavaria | 400     | 10    | 5   | 4,000 | OK     |
 * | Pan     | —        | —       | 100     | 3     | 5   | 300   | LOW    |
 * | Ron     | Licores  | Caldas  | 4,000   | 0     | 2   | 0     | OUT    |
 * | Vino    | Licores  | —       | 1,000.5 | 4     | 4   | 4,002 | LOW    |
 *
 * Plus one inactive and one deleted product, which no report of stock counts.
 *
 * Sales (days of Bogotá, UTC-5), for the rotation from November 1st to 10th:
 * Cerveza 4 (1st 00:05) + 6 (10th 23:30), Ron 1 and Agua 11 (5th). Outside it:
 * 3 Cerveza on October 31st 23:59, 7 on November 11th 00:05 and 50 cancelled.
 *
 * Movements: see `MOVEMENTS` below.
 */
describe('reportes de inventario por HTTP (#360)', { timeout: 30_000 }, () => {
  const app = createApp();
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let beta: Tenant;
  let contract: OpenApiDocument;
  let owner: string;
  let admin: string;
  let betaOwner: string;
  const ids = {} as Record<
    'north' | 'water' | 'beer' | 'bread' | 'rum' | 'wine' | 'liquor' | 'bavaria' | 'entry' | 'exit' | 'adjustment',
    string
  >;

  const get = async (report: Report, query: Record<string, string>, cookie = owner) => {
    const res = await request(app).get(`${REPORTS}/${report}`).query(query).set({ cookie });
    assertMatchesContract(contract, res, 'get', `${REPORTS}/${report}`);
    return res;
  };
  const NOV_1_10 = { from: '2026-11-01', to: '2026-11-10' };
  /** The reports of a range need one; the ones of today's stock take none. */
  const queryOf = (report: Report): Record<string, string> =>
    report === 'rotation' || report === 'movements' ? NOV_1_10 : {};
  const names = (rows: Array<{ productName: string }>) => rows.map((row) => row.productName);

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa-inventario');
    beta = await fixtures.createTenant('beta-inventario');
    owner = await signIn(app, alpha.owner.email);
    admin = await signIn(app, alpha.admin.email);
    betaOwner = await signIn(app, beta.owner.email);

    const organizationId = alpha.organization.id;
    ids.north = (await db.store.create({ data: { organizationId, name: 'Tienda norte', address: 'Calle 2' } })).id;
    const drinks = (await db.category.create({ data: { organizationId, name: 'Bebidas' } })).id;
    ids.liquor = (await db.category.create({ data: { organizationId, name: 'Licores' } })).id;
    ids.bavaria = (await db.brand.create({ data: { organizationId, name: 'Bavaria' } })).id;
    const caldas = (await db.brand.create({ data: { organizationId, name: 'Caldas' } })).id;
    const unit = (await db.unitMeasure.create({ data: { organizationId, name: 'Unidad', abbreviation: 'und' } })).id;
    const product = async (
      name: string,
      costPrice: number,
      currentStock: number,
      minStock: number,
      extra: { categoryId?: string; brandId?: string; unitMeasureId?: string; sku?: string; isActive?: boolean; isDeleted?: boolean } = {},
    ) =>
      (await db.product.create({ data: { organizationId, name, costPrice, salePrice: 9_000, currentStock, minStock, ...extra } })).id;
    ids.water = await product('Agua', 10, 99, 0);
    ids.beer = await product('Cerveza', 400, 10, 5, { categoryId: drinks, brandId: ids.bavaria, unitMeasureId: unit, sku: 'CER-1' });
    ids.bread = await product('Pan', 100, 3, 5);
    ids.rum = await product('Ron', 4_000, 0, 2, { categoryId: ids.liquor, brandId: caldas });
    ids.wine = await product('Vino', 1_000.5, 4, 4, { categoryId: ids.liquor });
    await product('Descontinuado', 700, 7, 0, { isActive: false });
    await product('Borrado', 800, 8, 0, { isDeleted: true });

    const register = await db.cashRegister.create({ data: { organizationId, storeId: alpha.store.id, name: 'Caja inventario' } });
    const shift = await db.cashShift.create({
      data: { organizationId, cashRegisterId: register.id, openedById: alpha.admin.id, base: 0 },
    });
    const seller = await db.seller.create({ data: { organizationId, name: 'Ana' } });
    let n = 0;
    const sell = async (at: string, productId: string, quantity: number, status: 'PAID' | 'CANCELLED' = 'PAID') => {
      await db.sale.create({
        data: {
          organizationId,
          storeId: alpha.store.id,
          shiftId: shift.id,
          userId: alpha.admin.id,
          sellerId: seller.id,
          saleNumber: `I-${++n}`,
          subtotal: quantity * 9_000,
          total: quantity * 9_000,
          status,
          saleDate: new Date(at),
          saleItems: { create: [{ productId, quantity, unitPrice: 9_000, subtotal: quantity * 9_000 }] },
        },
      });
    };
    await sell('2026-10-31T23:59:00-05:00', ids.beer, 3);
    await sell('2026-11-01T00:05:00-05:00', ids.beer, 4);
    await sell('2026-11-05T12:00:00-05:00', ids.rum, 1);
    await sell('2026-11-05T12:00:00-05:00', ids.water, 11);
    await sell('2026-11-05T13:00:00-05:00', ids.beer, 50, 'CANCELLED');
    await sell('2026-11-10T23:30:00-05:00', ids.beer, 6);
    await sell('2026-11-11T00:05:00-05:00', ids.beer, 7);

    const move = async (
      at: string,
      productId: string,
      type: 'IN' | 'OUT' | 'ADJUSTMENT',
      quantity: number,
      previousStock: number,
      newStock: number,
      extra: { storeId?: string; userId?: string; reason?: string } = {},
    ) =>
      (
        await db.stockMovement.create({
          data: { organizationId, productId, type, quantity, previousStock, newStock, createdAt: new Date(at), ...extra },
        })
      ).id;
    // MOVEMENTS: outside November 1st to 10th, one the evening before and one just after.
    await move('2026-10-31T23:59:00-05:00', ids.rum, 'IN', 2, 0, 2);
    ids.entry = await move('2026-11-01T00:00:00-05:00', ids.beer, 'IN', 20, 0, 20, {
      storeId: alpha.store.id,
      userId: alpha.owner.id,
      reason: 'Compra recibida',
    });
    ids.exit = await move('2026-11-05T12:00:00-05:00', ids.beer, 'OUT', 10, 20, 10, {
      storeId: alpha.store.id,
      userId: alpha.owner.id,
      reason: 'Venta',
    });
    // The Ajuste's quantity is the stock it leaves.
    ids.adjustment = await move('2026-11-10T23:30:00-05:00', ids.bread, 'ADJUSTMENT', 3, 5, 3, { storeId: ids.north });
    await move('2026-11-11T00:00:00-05:00', ids.rum, 'OUT', 2, 2, 0);

    // Beta: one product, one movement of the same days.
    const betaId = beta.organization.id;
    const foreign = await db.product.create({
      data: { organizationId: betaId, name: 'Ajeno', costPrice: 5, salePrice: 10, currentStock: 2, minStock: 0 },
    });
    await db.stockMovement.create({
      data: {
        organizationId: betaId,
        productId: foreign.id,
        type: 'IN',
        quantity: 2,
        previousStock: 0,
        newStock: 2,
        createdAt: new Date('2026-11-05T12:00:00-05:00'),
      },
    });
  }, 60_000);
  afterAll(async () => {
    await fixtures.cleanUp();
  });

  describe('estado del stock', () => {
    const bread = () => ({
      productId: ids.bread,
      productName: 'Pan',
      sku: null,
      currentStock: 3,
      minStock: 5,
      costPrice: 100,
      stockValue: 300,
      category: null,
      brand: null,
      unitMeasure: null,
      status: 'LOW',
    });

    it('da cada producto activo con su estado y su valor, y las alertas con los agotados primero', async () => {
      const res = await get('stock-status', {});

      expect(res.status).toBe(200);
      // Value 990 + 4,000 + 300 + 0 + 4,002. Average level (99 + 10 + 3 + 0 + 4) / 5.
      expect(res.body.summary).toEqual({
        totalProducts: 5,
        totalStockValue: 9_292,
        lowStockCount: 2,
        outOfStockCount: 1,
        averageStockLevel: 23.2,
      });
      expect(names(res.body.data)).toEqual(['Agua', 'Cerveza', 'Pan', 'Ron', 'Vino']);
      expect(res.body.data[1]).toEqual({
        productId: ids.beer,
        productName: 'Cerveza',
        sku: 'CER-1',
        currentStock: 10,
        minStock: 5,
        costPrice: 400,
        stockValue: 4_000,
        category: 'Bebidas',
        brand: 'Bavaria',
        unitMeasure: 'und',
        status: 'OK',
      });
      expect(res.body.data[2]).toEqual(bread());
      expect(res.body.alerts.map((row: { productName: string; status: string }) => [row.productName, row.status])).toEqual([
        ['Ron', 'OUT'],
        ['Pan', 'LOW'],
        ['Vino', 'LOW'],
      ]);
    });

    it('con lowStock el resumen cuenta solo los productos bajos o agotados', async () => {
      const res = await get('stock-status', { lowStock: 'true' });

      expect(names(res.body.data)).toEqual(['Pan', 'Ron', 'Vino']);
      // Value 300 + 0 + 4,002; average (3 + 0 + 4) / 3.
      expect(res.body.summary).toEqual({
        totalProducts: 3,
        totalStockValue: 4_302,
        lowStockCount: 2,
        outOfStockCount: 1,
        averageStockLevel: 2.33,
      });
    });

    it('con outOfStock solo los agotados, y con false no filtra', async () => {
      const out = await get('stock-status', { outOfStock: 'true' });
      const all = await get('stock-status', { outOfStock: 'false', lowStock: 'false' });

      expect(names(out.body.data)).toEqual(['Ron']);
      expect(out.body.summary).toMatchObject({ totalProducts: 1, totalStockValue: 0, averageStockLevel: 0 });
      expect(all.body.summary.totalProducts).toBe(5);
    });

    it.each([
      ['categoría', () => ({ categoryId: ids.liquor }), ['Ron', 'Vino']],
      ['marca', () => ({ brandId: ids.bavaria }), ['Cerveza']],
      ['producto', () => ({ productId: ids.bread }), ['Pan']],
    ])('filtra por %s', async (_filter, query, expected) => {
      const res = await get('stock-status', query());

      expect(names(res.body.data)).toEqual(expected);
      expect(res.body.summary.totalProducts).toBe(expected.length);
    });
  });

  describe('valorización', () => {
    it('suma el stock al costo, por producto, por categoría y por marca', async () => {
      const res = await get('valuation', {});

      expect(res.status).toBe(200);
      expect(res.body.summary).toEqual({
        totalInventoryValue: 9_292,
        totalProducts: 5,
        valueByCategory: { Bebidas: 4_000, Licores: 4_002, 'Sin Categoría': 1_290 },
        valueByBrand: { Bavaria: 4_000, Caldas: 0, 'Sin Marca': 5_292 },
      });
      expect(res.body.data.map((row: { productName: string; totalValue: number }) => [row.productName, row.totalValue])).toEqual([
        ['Vino', 4_002],
        ['Cerveza', 4_000],
        ['Agua', 990],
        ['Pan', 300],
        ['Ron', 0],
      ]);
      expect(res.body.data[1]).toEqual({
        productId: ids.beer,
        productName: 'Cerveza',
        sku: 'CER-1',
        currentStock: 10,
        costPrice: 400,
        totalValue: 4_000,
        category: 'Bebidas',
        brand: 'Bavaria',
        unitMeasure: 'und',
      });
    });

    it('con una categoría solo sus productos', async () => {
      const res = await get('valuation', { categoryId: ids.liquor });

      expect(res.body.summary).toEqual({
        totalInventoryValue: 4_002,
        totalProducts: 2,
        valueByCategory: { Licores: 4_002 },
        valueByBrand: { Caldas: 0, 'Sin Marca': 4_002 },
      });
    });
  });

  describe('rotación', () => {
    const rows = (body: { data: Array<Record<string, unknown>> }) =>
      body.data.map((row) => [row.productName, row.totalSold, row.rotationRate, row.daysInInventory, row.classification]);

    it('anualiza lo vendido en los 10 días del rango sobre el inventario medio', async () => {
      const res = await get('rotation', NOV_1_10);

      expect(res.status).toBe(200);
      // rate = sold / ((stock + sold) / 2) × 365 / 10. Ron 1 / 0.5, Cerveza 10 / 10, Agua 11 / 55.
      expect(rows(res.body)).toEqual([
        ['Ron', 1, 73, 5, 'A'],
        ['Cerveza', 10, 36.5, 10, 'A'],
        ['Agua', 11, 7.3, 50, 'B'],
        ['Pan', 0, 0, 0, 'C'],
        ['Vino', 0, 0, 0, 'C'],
      ]);
      // (73 + 36.5 + 7.3) / 5
      expect(res.body.summary).toEqual({
        averageRotationRate: 23.36,
        fastMovingCount: 2,
        slowMovingCount: 1,
        noMovementCount: 2,
      });
    });

    it('un solo día: la venta de las 23:30 es de ese día y la de las 00:05 siguientes no', async () => {
      const res = await get('rotation', { from: '2026-11-10', to: '2026-11-10', productId: ids.beer });

      // 6 / ((10 + 6) / 2) × 365 / 1
      expect(rows(res.body)).toEqual([['Cerveza', 6, 273.75, 1, 'A']]);
    });

    it('con una categoría solo sus productos', async () => {
      const res = await get('rotation', { ...NOV_1_10, categoryId: ids.liquor });

      expect(res.body.data.map((row: { productName: string }) => row.productName)).toEqual(['Ron', 'Vino']);
      expect(res.body.summary).toEqual({ averageRotationRate: 36.5, fastMovingCount: 1, slowMovingCount: 0, noMovementCount: 1 });
    });
  });

  describe('movimientos', () => {
    it('lista los del rango del más reciente al más antiguo y suma por tipo', async () => {
      const res = await get('movements', NOV_1_10);

      expect(res.status).toBe(200);
      expect(res.body.summary).toEqual({ totalMovements: 3, totalIn: 20, totalOut: 10, totalAdjustments: 3 });
      expect(res.body.data.map((row: { movementId: string }) => row.movementId)).toEqual([ids.adjustment, ids.exit, ids.entry]);
      expect(res.body.data[0]).toEqual({
        movementId: ids.adjustment,
        productId: ids.bread,
        productName: 'Pan',
        type: 'ADJUSTMENT',
        quantity: 3,
        previousStock: 5,
        newStock: 3,
        reason: '',
        date: '2026-11-11T04:30:00.000Z',
        userName: 'Sistema',
      });
      expect(res.body.data[2]).toMatchObject({ reason: 'Compra recibida', userName: alpha.owner.name });
    });

    it('filtra por tienda y por producto', async () => {
      const north = await get('movements', { ...NOV_1_10, storeId: ids.north });
      const beer = await get('movements', { ...NOV_1_10, productId: ids.beer });

      expect(north.body.summary).toEqual({ totalMovements: 1, totalIn: 0, totalOut: 0, totalAdjustments: 3 });
      expect(beer.body.summary).toEqual({ totalMovements: 2, totalIn: 20, totalOut: 10, totalAdjustments: 0 });
    });

    it('detalla los 1.000 más recientes y el resumen los cuenta todos', async () => {
      await db.stockMovement.createMany({
        data: Array.from({ length: 1_001 }, (_, i) => ({
          organizationId: alpha.organization.id,
          productId: ids.water,
          type: 'IN' as const,
          quantity: 1,
          previousStock: i,
          newStock: i + 1,
          createdAt: new Date(Date.parse('2026-09-01T12:00:00-05:00') + i * 1_000),
        })),
      });

      const res = await get('movements', { from: '2026-09-01', to: '2026-09-01' });

      expect(res.body.summary).toMatchObject({ totalMovements: 1_001, totalIn: 1_001 });
      expect(res.body.data).toHaveLength(1_000);
      expect(res.body.data[0].newStock).toBe(1_001);
    });
  });

  it('@pos/api-client lee el estado del stock con sus filtros', async () => {
    const server = await listen(app);
    const api = createApiClient({ baseUrl: server.url, getCookie: () => owner });

    const report = await unwrap(
      api.GET('/api/v1/reports/inventory/stock-status', { params: { query: { outOfStock: 'true' } } }),
    ).finally(server.close);

    expect(report.data.map((row) => row.productName)).toEqual(['Ron']);
  });

  describe('permisos, aislamiento y filtros', () => {
    it.each(REPORTS_LIST)('%s: el administrador recibe 403', async (report) => {
      expect((await get(report, queryOf(report), admin)).status).toBe(403);
    });

    it.each(REPORTS_LIST)('%s: sin sesión, 401', async (report) => {
      expect((await request(app).get(`${REPORTS}/${report}`).query(queryOf(report))).status).toBe(401);
    });

    it.each(REPORTS_LIST)('%s: otra organización solo ve lo suyo, ni pidiendo un producto de alfa', async (report) => {
      const own = await get(report, queryOf(report), betaOwner);
      const foreign = await get(report, { ...queryOf(report), productId: ids.beer }, betaOwner);

      expect(names(own.body.data)).toEqual(['Ajeno']);
      expect(foreign.body.data).toEqual([]);
    });

    it.each([
      ['movements', 'storeId', () => alpha.store.id],
      ['stock-status', 'categoryId', () => ids.liquor],
      ['stock-status', 'brandId', () => ids.bavaria],
      ['valuation', 'categoryId', () => ids.liquor],
      ['valuation', 'brandId', () => ids.bavaria],
      ['rotation', 'categoryId', () => ids.liquor],
      ['rotation', 'brandId', () => ids.bavaria],
    ] as const)('%s: otra organización no ve nada filtrando por un %s de alfa', async (report, filter, id) => {
      const query = { ...queryOf(report), [filter]: id() };

      expect((await get(report, query)).body.data.length).toBeGreaterThan(0);
      const foreign = await get(report, query, betaOwner);
      expect(foreign.status).toBe(200);
      expect(foreign.body.data).toEqual([]);
    });

    it.each(['rotation', 'movements'] as const)('%s: `to` 366 días después de `from` responde 200 y 367 responde 422', async (report) => {
      expect((await get(report, { from: '2025-01-01', to: '2026-01-02' })).status).toBe(200);
      expect((await get(report, { from: '2025-01-01', to: '2026-01-03' })).status).toBe(422);
    });

    it.each([
      ['rotation', {}],
      ['movements', {}],
      ['rotation', { from: '2026-11-02', to: '2026-11-01' }],
      ['movements', { from: '2025-01-01', to: '2026-01-03' }],
      ['movements', { from: '2026-11-01', to: '2026-11-10', storeId: 'norte' }],
      ['stock-status', { lowStock: 'si' }],
      ['stock-status', { categoryId: 'licores' }],
      ['valuation', { brandId: 'bavaria' }],
    ] as Array<[Report, Record<string, string>]>)('%s con %o responde 422', async (report, query) => {
      const res = await get(report, query);

      expect(res.status).toBe(422);
      expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
    });
  });

  describe('paridad con la web', () => {
    /** What the web's pages send: always a range, with instants of the browser. */
    const dateRange = {
      startDate: new Date('2026-11-01T08:30:00-05:00'),
      endDate: new Date('2026-11-10T21:15:00-05:00'),
    };

    it.each(REPORTS_LIST)('%s: la web y la API dan lo mismo', async (report) => {
      const api = await get(report, queryOf(report));
      const actions = (await import(/* @vite-ignore */ WEB_INVENTORY_REPORTS)) as WebInventoryReports;
      web.actor = { userId: alpha.owner.id, organizationId: alpha.organization.id, role: 'OWNER', storeId: null };
      const fromWeb = await runAsTenant(alpha.organization.id, () => actions[WEB_ACTION[report]]({ dateRange }));

      expect(api.status).toBe(200);
      expect(fromWeb.status).toBe(200);
      expect(api.body.data.length).toBeGreaterThan(0);
      expect(JSON.parse(JSON.stringify(fromWeb.data))).toEqual(api.body);
    });
  });
});
