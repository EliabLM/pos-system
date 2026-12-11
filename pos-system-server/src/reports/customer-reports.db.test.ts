import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApiClient, unwrap } from '@pos/api-client';
import type { Actor } from '@pos/core/actor-error';
import { businessDayKey } from '@pos/core/business-day';
import { runAsTenant } from '@pos/core/tenant';
import { createApp } from '../app.js';
import type { OpenApiDocument } from '../contract/openapi.js';
import { assertMatchesContract, readContract } from '../test/contract.js';
import { createTenantFixtures, signIn, type Tenant } from '../test/fixtures.js';
import { listen } from '../test/listen.js';

const REPORTS = '/api/v1/reports/customers';
const DAY_MS = 24 * 60 * 60 * 1000;
/** Noon of the business day that was `days` ago. */
const daysAgo = (days: number) => new Date(`${businessDayKey(new Date(Date.now() - days * DAY_MS))}T12:00:00-05:00`);
const REPORTS_LIST = ['summary', 'top', 'segments', 'retention', 'activity', 'cohorts'] as const;
type Report = (typeof REPORTS_LIST)[number];
/** Cohorts read the whole history: they take no date range. */
const RANGED = REPORTS_LIST.filter((report) => report !== 'cohorts');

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
const WEB_CUSTOMER_REPORTS = new URL('../../../pos-system-client/src/actions/reports/customer-reports.ts', import.meta.url).pathname;
type WebAction = (filters: unknown) => Promise<{ status: number; message: string; data: unknown }>;
const WEB_ACTION = {
  summary: 'getCustomerSummary',
  top: 'getTopCustomers',
  segments: 'getCustomerSegments',
  retention: 'getCustomerRetention',
  activity: 'getCustomerActivitySegments',
  cohorts: 'getCohortAnalysis',
} as const satisfies Record<Report, string>;

/**
 * The customer reports by HTTP (#361) against known sales, with every number
 * worked out by hand. Days are business days of Bogotá (UTC-5): a sale at 23:30
 * of March 31st is 04:30 UTC of April 1st and belongs to March.
 *
 * Customers of alfa: Carla, Diego (created on March 1st at 00:30), Elena
 * (created on February 29th at 23:30), Fabio (never bought) and Gina (deleted).
 *
 * Sales, `[Bogotá] customer store = total`:
 *
 * - [Feb 29 23:30] Carla centro = 500
 * - [Mar 01 00:05] Carla centro = 10,000
 * - [Mar 31 23:30] Carla centro = 20,000
 * - [Apr 01 00:05] Carla centro = 700
 * - [Mar 10 12:00] Diego centro = 6,000
 * - [Mar 15 12:00] Elena norte = 4,000, on credit (counts)
 * - [Mar 15 13:00] no customer, centro = 99,000: not a customer's purchase
 * - [Mar 20 12:00] Diego centro = 50,000 — CANCELLED, never counts
 * - [Mar 12 12:00] Gina (deleted) centro = 70,000: not in the customer reports
 *
 * Beta's customer buys 9,999 on March 15th: never in alfa's reports.
 *
 * Retention and activity look back from today, so gama has sales some days
 * ago: A 100 (1,000) and 10 (3,000); B 45 (2,000); C 120 (5,000, norte);
 * D 220 (200) and 200 (800); E never bought.
 */
describe('reportes de clientes por HTTP (#361)', { timeout: 30_000 }, () => {
  const app = createApp();
  const fixtures = createTenantFixtures(app);
  const { db } = fixtures;
  let alpha: Tenant;
  let beta: Tenant;
  let contract: OpenApiDocument;
  let owner: string;
  let admin: string;
  let betaOwner: string;
  let gamma: Tenant;
  let gammaOwner: string;
  let gammaNorth: string;
  const ids = {} as Record<'north' | 'carla' | 'diego' | 'elena', string>;

  const get = async (report: Report, query: Record<string, string>, cookie = owner) => {
    const res = await request(app).get(`${REPORTS}/${report}`).query(query).set({ cookie });
    assertMatchesContract(contract, res, 'get', `${REPORTS}/${report}`);
    return res;
  };
  const MARCH = { from: '2024-03-01', to: '2024-03-31' };

  /** A tenant's store with an open shift, and `sell` for its sales. */
  const seller = async (tenant: Tenant) => {
    const organizationId = tenant.organization.id;
    const sellerId = (await db.seller.create({ data: { organizationId, name: 'Ana' } })).id;
    /** One open shift per person: the owner opens the second one. */
    const shiftIn = async (storeId: string, openedById: string) => {
      const register = await db.cashRegister.create({
        data: { organizationId, storeId, name: `Caja ${storeId.slice(0, 4)}` },
      });
      return (await db.cashShift.create({ data: { organizationId, cashRegisterId: register.id, openedById, base: 0 } })).id;
    };
    const main = { storeId: tenant.store.id, shiftId: await shiftIn(tenant.store.id, tenant.admin.id) };
    let n = 0;
    const sell = async (
      at: string | Date,
      customerId: string | null,
      total: number,
      { where = main, status = 'PAID' as 'PAID' | 'PENDING' | 'CANCELLED' } = {},
    ) => {
      await db.sale.create({
        data: {
          organizationId,
          ...where,
          userId: tenant.admin.id,
          sellerId,
          customerId,
          saleNumber: `C-${++n}`,
          subtotal: total,
          total,
          status,
          saleDate: new Date(at),
        },
      });
    };
    const otherStore = async (name: string) => {
      const store = await db.store.create({ data: { organizationId, name, address: 'Calle 2' } });
      return { storeId: store.id, shiftId: await shiftIn(store.id, tenant.owner.id) };
    };
    return { sell, otherStore };
  };

  const customer = async (
    tenant: Tenant,
    firstName: string,
    createdAt = '2024-01-10T12:00:00-05:00',
    extra: { email?: string; isDeleted?: boolean } = {},
  ) =>
    (
      await db.customer.create({
        data: { organizationId: tenant.organization.id, firstName, lastName: 'Prueba', createdAt: new Date(createdAt), ...extra },
      })
    ).id;

  beforeAll(async () => {
    contract = await readContract(app);
    alpha = await fixtures.createTenant('alfa-clientes');
    beta = await fixtures.createTenant('beta-clientes');
    owner = await signIn(app, alpha.owner.email);
    admin = await signIn(app, alpha.admin.email);
    betaOwner = await signIn(app, beta.owner.email);

    const { sell, otherStore } = await seller(alpha);
    const north = await otherStore('Tienda norte');
    ids.north = north.storeId;
    ids.carla = await customer(alpha, 'Carla', undefined, { email: 'carla@pos.test' });
    ids.diego = await customer(alpha, 'Diego', '2024-03-01T00:30:00-05:00');
    ids.elena = await customer(alpha, 'Elena', '2024-02-29T23:30:00-05:00');
    await customer(alpha, 'Fabio');
    const gina = await customer(alpha, 'Gina', undefined, { isDeleted: true });

    await sell('2024-02-29T23:30:00-05:00', ids.carla, 500);
    await sell('2024-03-01T00:05:00-05:00', ids.carla, 10_000);
    await sell('2024-03-31T23:30:00-05:00', ids.carla, 20_000);
    await sell('2024-04-01T00:05:00-05:00', ids.carla, 700);
    await sell('2024-03-10T12:00:00-05:00', ids.diego, 6_000);
    await sell('2024-03-15T12:00:00-05:00', ids.elena, 4_000, { where: north, status: 'PENDING' });
    await sell('2024-03-15T13:00:00-05:00', null, 99_000);
    await sell('2024-03-20T12:00:00-05:00', ids.diego, 50_000, { status: 'CANCELLED' });
    await sell('2024-03-12T12:00:00-05:00', gina, 70_000);

    const other = await seller(beta);
    await other.sell('2024-03-15T12:00:00-05:00', await customer(beta, 'Ajeno', '2024-03-02T12:00:00-05:00'), 9_999);

    gamma = await fixtures.createTenant('gama-clientes');
    gammaOwner = await signIn(app, gamma.owner.email);
    const recent = await seller(gamma);
    const recentNorth = await recent.otherStore('Tienda norte');
    gammaNorth = recentNorth.storeId;
    const [a, b, c, d] = [await customer(gamma, 'A'), await customer(gamma, 'B'), await customer(gamma, 'C'), await customer(gamma, 'D')];
    await customer(gamma, 'E');
    await recent.sell(daysAgo(100), a, 1_000);
    await recent.sell(daysAgo(10), a, 3_000);
    await recent.sell(daysAgo(45), b, 2_000);
    await recent.sell(daysAgo(120), c, 5_000, { where: recentNorth });
    await recent.sell(daysAgo(220), d, 200);
    await recent.sell(daysAgo(200), d, 800);
  }, 60_000);
  afterAll(async () => {
    await fixtures.cleanUp();
  });

  describe('resumen', () => {
    it('marzo: clientes, activos, nuevos y lo que compraron, en días de Bogotá', async () => {
      const res = await get('summary', MARCH);

      expect(res.status).toBe(200);
      // 10,000 + 20,000 + 6,000 + 4,000 in 4 sales of 3 customers; Diego is the new one.
      expect(res.body).toEqual({
        totalCustomers: 4,
        activeCustomers: 3,
        newCustomers: 1,
        totalPurchases: 4,
        averagePurchaseValue: 10_000,
        customerLifetimeValue: 13_333.33,
      });
    });

    it('con la tienda, activos y compras son los de esa tienda', async () => {
      const norte = await get('summary', { ...MARCH, storeId: ids.north });
      const centro = await get('summary', { ...MARCH, storeId: alpha.store.id });

      expect(norte.body).toMatchObject({ totalCustomers: 4, activeCustomers: 1, totalPurchases: 1, customerLifetimeValue: 4_000 });
      expect(centro.body).toMatchObject({ activeCustomers: 2, totalPurchases: 3, averagePurchaseValue: 12_000, customerLifetimeValue: 18_000 });
    });
  });

  describe('mejores clientes', () => {
    it('marzo: compras, gasto, ticket y frecuencia de cada uno, del que más gastó al que menos', async () => {
      const res = await get('top', MARCH);

      expect(res.status).toBe(200);
      // 31 days are 31/30 months: 2 purchases → 1.94 a month, 1 purchase → 0.97.
      expect(res.body.data).toEqual([
        { customerId: ids.carla, customerName: 'Carla Prueba', email: 'carla@pos.test', totalPurchases: 2, totalSpent: 30_000, averageTicket: 15_000, lastPurchaseDay: '2024-03-31', frequency: 1.94 },
        { customerId: ids.diego, customerName: 'Diego Prueba', email: null, totalPurchases: 1, totalSpent: 6_000, averageTicket: 6_000, lastPurchaseDay: '2024-03-10', frequency: 0.97 },
        { customerId: ids.elena, customerName: 'Elena Prueba', email: null, totalPurchases: 1, totalSpent: 4_000, averageTicket: 4_000, lastPurchaseDay: '2024-03-15', frequency: 0.97 },
      ]);
    });

    it('un solo día: la frecuencia es sobre 1/30 de mes', async () => {
      const res = await get('top', { from: '2024-03-31', to: '2024-03-31' });

      expect(res.body.data).toEqual([expect.objectContaining({ customerName: 'Carla Prueba', totalSpent: 20_000, frequency: 30 })]);
    });

    it('con la tienda norte solo Elena', async () => {
      const res = await get('top', { ...MARCH, storeId: ids.north });

      expect(res.body.data.map((row: { customerName: string }) => row.customerName)).toEqual(['Elena Prueba']);
    });
  });

  describe('segmentos por gasto', () => {
    it('marzo: reparte a los clientes por lo que gastaron, con su parte de los ingresos', async () => {
      const res = await get('segments', MARCH);

      expect(res.status).toBe(200);
      // 3 customers: VIP, Premium and Regular take one each (at least one per segment, in order).
      expect(res.body.data).toEqual([
        { segment: 'VIP', customerCount: 1, totalRevenue: 30_000, averageSpent: 30_000, percentage: 75 },
        { segment: 'Premium', customerCount: 1, totalRevenue: 6_000, averageSpent: 6_000, percentage: 15 },
        { segment: 'Regular', customerCount: 1, totalRevenue: 4_000, averageSpent: 4_000, percentage: 10 },
        { segment: 'Ocasional', customerCount: 0, totalRevenue: 0, averageSpent: 0, percentage: 0 },
      ]);
    });

    it('sin compras en el rango no hay segmentos', async () => {
      const res = await get('segments', { from: '2024-05-01', to: '2024-05-31' });

      expect(res.body.data).toEqual([]);
    });
  });

  /** The last 300 days, as the retention page asks. */
  const recentRange = () => ({ from: businessDayKey(daysAgo(300)), to: businessDayKey(new Date()) });

  describe('retención', () => {
    it('activos los que compraron hace 30 días o menos; nuevos con una compra, recurrentes con varias', async () => {
      const res = await get('retention', recentRange(), gammaOwner);

      expect(res.status).toBe(200);
      // Only A of 5 is active. A's purchases are 90 days apart and D's 20: 55 on average.
      expect(res.body).toEqual({
        retentionRate: 20,
        churnRate: 80,
        activeCustomers: 1,
        inactiveCustomers: 4,
        newCustomers: 2,
        returningCustomers: 2,
        averageDaysBetweenPurchases: 55,
      });
    });

    it('con la tienda solo cuentan las compras en ella', async () => {
      const res = await get('retention', { ...recentRange(), storeId: gammaNorth }, gammaOwner);

      expect(res.body).toEqual({
        retentionRate: 0,
        churnRate: 100,
        activeCustomers: 0,
        inactiveCustomers: 5,
        newCustomers: 1,
        returningCustomers: 0,
        averageDaysBetweenPurchases: 0,
      });
    });
  });

  describe('actividad', () => {
    it('reparte a los clientes por los días desde su última compra, con lo que gastó cada grupo en promedio', async () => {
      const res = await get('activity', recentRange(), gammaOwner);

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual([
        { segment: 'Activos (0-30 días)', customerCount: 1, percentage: 20, averageSpent: 4_000, daysSinceLastPurchase: 15 },
        { segment: 'Ocasionales (30-90 días)', customerCount: 1, percentage: 20, averageSpent: 2_000, daysSinceLastPurchase: 60 },
        { segment: 'Dormidos (90-180 días)', customerCount: 1, percentage: 20, averageSpent: 5_000, daysSinceLastPurchase: 135 },
        { segment: 'Inactivos (180+ días)', customerCount: 1, percentage: 20, averageSpent: 1_000, daysSinceLastPurchase: 270 },
        { segment: 'Nuevos (sin compras)', customerCount: 1, percentage: 20, averageSpent: 0, daysSinceLastPurchase: null },
      ]);
    });

    it('con la tienda, quien no compró en ella cuenta como sin compras', async () => {
      const res = await get('activity', { ...recentRange(), storeId: gammaNorth }, gammaOwner);

      expect(res.body.data.map((row: { customerCount: number }) => row.customerCount)).toEqual([0, 0, 1, 0, 4]);
    });
  });

  describe('cohortes', () => {
    type Cohort = {
      cohortMonth: string;
      cohortSize: number;
      retentionByMonth: Array<{ month: number; calendarMonth: string; retainedCustomers: number; retentionRate: number }>;
    };
    const retained = (cohort: Cohort) => cohort.retentionByMonth.map((row) => row.retainedCustomers);

    it('agrupa por el mes de la primera compra, en hora de Bogotá, y sigue cada grupo 12 meses', async () => {
      const res = await get('cohorts', {});

      expect(res.status).toBe(200);
      const cohorts = res.body.data as Cohort[];
      // Carla's first purchase is February 29th at 23:30; Diego's and Elena's are in March.
      expect(cohorts.map((c) => [c.cohortMonth, c.cohortSize])).toEqual([
        ['2024-03', 2],
        ['2024-02', 1],
      ]);
      expect(retained(cohorts[0]!)).toEqual([2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
      // Carla buys in February, March and April.
      expect(retained(cohorts[1]!)).toEqual([1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
      expect(cohorts[1]!.retentionByMonth[1]).toEqual({ month: 1, calendarMonth: '2024-03', retainedCustomers: 1, retentionRate: 100 });
      expect(cohorts[1]!.retentionByMonth[12]).toEqual({ month: 12, calendarMonth: '2025-02', retainedCustomers: 0, retentionRate: 0 });
    });

    it('con la tienda solo cuentan las compras en ella', async () => {
      const res = await get('cohorts', { storeId: ids.north });

      expect((res.body.data as Cohort[]).map((c) => [c.cohortMonth, c.cohortSize])).toEqual([['2024-03', 1]]);
    });
  });

  describe('permisos y aislamiento', () => {
    const queryOf = (report: Report) => (report === 'cohorts' ? {} : MARCH);

    it.each(REPORTS_LIST)('%s: el administrador recibe 403', async (report) => {
      const res = await get(report, queryOf(report), admin);

      expect(res.status).toBe(403);
    });

    it.each(REPORTS_LIST)('%s: sin sesión, 401', async (report) => {
      const res = await request(app).get(`${REPORTS}/${report}`).query(queryOf(report));

      expect(res.status).toBe(401);
    });

    it('el propietario de otra organización solo ve su cliente', async () => {
      expect((await get('summary', MARCH, betaOwner)).body).toMatchObject({ totalCustomers: 1, totalPurchases: 1, customerLifetimeValue: 9_999 });
      expect((await get('top', MARCH, betaOwner)).body.data.map((row: { customerName: string }) => row.customerName)).toEqual(['Ajeno Prueba']);
      expect((await get('cohorts', {}, betaOwner)).body.data.map((c: { cohortSize: number }) => c.cohortSize)).toEqual([1]);
    });

    it.each(['top', 'segments', 'cohorts'] as const)('%s: con la tienda de otra organización no hay nada', async (report) => {
      const res = await get(report, { ...queryOf(report), storeId: alpha.store.id }, betaOwner);

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual([]);
    });

    it('con la tienda de otra organización nadie compró', async () => {
      const foreign = { ...MARCH, storeId: alpha.store.id };

      expect((await get('summary', foreign, betaOwner)).body).toMatchObject({ activeCustomers: 0, totalPurchases: 0 });
      expect((await get('retention', foreign, betaOwner)).body).toMatchObject({ activeCustomers: 0, newCustomers: 0 });
      expect((await get('activity', foreign, betaOwner)).body.data.map((row: { customerCount: number }) => row.customerCount)).toEqual([0, 0, 0, 0, 1]);
    });
  });

  describe('filtros inválidos', () => {
    it.each(RANGED)('%s: sin rango, invertido o de más de 366 días responde 422', async (report) => {
      for (const query of [{}, { from: '2024-03-31', to: '2024-03-01' }, { from: '2023-01-01', to: '2024-03-01' }]) {
        const res = await get(report, query);

        expect(res.status).toBe(422);
        expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
      }
    });

    it.each(REPORTS_LIST)('%s: una tienda que no es un id responde 422', async (report) => {
      const res = await get(report, { ...MARCH, storeId: 'centro' });

      expect(res.status).toBe(422);
      expect(res.body.errors).toEqual([expect.objectContaining({ field: 'storeId' })]);
    });
  });

  it('@pos/api-client lee los mejores clientes y las cohortes', async () => {
    const server = await listen(app);
    const api = createApiClient({ baseUrl: server.url, getCookie: () => owner });
    try {
      const top = await unwrap(api.GET('/api/v1/reports/customers/top', { params: { query: { ...MARCH, storeId: ids.north } } }));
      const cohorts = await unwrap(api.GET('/api/v1/reports/customers/cohorts', { params: { query: { storeId: ids.north } } }));

      expect(top.data.map((row) => [row.customerName, row.totalSpent])).toEqual([['Elena Prueba', 4_000]]);
      expect(cohorts.data.map((cohort) => cohort.cohortMonth)).toEqual(['2024-03']);
    } finally {
      await server.close();
    }
  });

  describe('paridad con la web', () => {
    type Row = Record<string, unknown>;
    const runWeb = async (tenant: Tenant, report: Report, filters: unknown) => {
      const actions = (await import(/* @vite-ignore */ WEB_CUSTOMER_REPORTS)) as Record<(typeof WEB_ACTION)[Report], WebAction>;
      web.actor = { userId: tenant.owner.id, organizationId: tenant.organization.id, role: 'OWNER', storeId: null };
      return runAsTenant(tenant.organization.id, () => actions[WEB_ACTION[report]](filters));
    };
    /** The API's JSON of the web's answer: days instead of instants and `null` instead of absent. */
    const asJson = (report: Report, data: unknown): unknown => {
      const json = JSON.parse(JSON.stringify(data)) as unknown;
      if (report === 'summary' || report === 'retention') return json;
      const rows = json as Row[];
      if (report === 'top') {
        return {
          data: rows.map(({ lastPurchaseDate, email, ...row }) => ({
            ...row,
            email: email ?? null,
            lastPurchaseDay: businessDayKey(new Date(lastPurchaseDate as string)),
          })),
        };
      }
      if (report === 'activity') {
        return { data: rows.map((row) => ({ ...row, daysSinceLastPurchase: row.daysSinceLastPurchase ?? null })) };
      }
      if (report === 'cohorts') {
        return {
          data: rows.map((cohort) => ({
            ...cohort,
            retentionByMonth: (cohort.retentionByMonth as Row[]).map(({ monthLabel: _label, ...row }) => row),
          })),
        };
      }
      return { data: rows };
    };

    it.each(REPORTS_LIST.flatMap((report) => [[report, false], [report, true]] as const))(
      '%s (con tienda: %s): la web y la API dan lo mismo',
      async (report, byStore) => {
        // Retention and activity look back from today: gama's recent sales.
        const recent = report === 'retention' || report === 'activity';
        const tenant = recent ? gamma : alpha;
        const range = recent ? recentRange() : MARCH;
        const store = byStore ? { storeId: recent ? gammaNorth : ids.north } : {};
        const api = await get(report, report === 'cohorts' ? store : { ...range, ...store }, recent ? gammaOwner : owner);
        // What the web's page sends: instants of the browser, any hour of the first and last day.
        const fromWeb = await runWeb(tenant, report, {
          dateRange: { startDate: new Date(`${range.from}T08:30:00-05:00`), endDate: new Date(`${range.to}T21:15:00-05:00`) },
          ...store,
        });

        expect(api.status).toBe(200);
        expect(fromWeb.status).toBe(200);
        expect(asJson(report, fromWeb.data)).toEqual(api.body);
      },
    );

    it('la web nombra cada mes de la cohorte', async () => {
      const fromWeb = await runWeb(alpha, 'cohorts', { dateRange: { startDate: new Date(), endDate: new Date() } });
      const cohorts = fromWeb.data as Array<{ retentionByMonth: Array<{ monthLabel: string }> }>;

      expect(cohorts[1]!.retentionByMonth.slice(0, 2).map((row) => row.monthLabel)).toEqual(['feb 2024', 'mar 2024']);
    });
  });
});
