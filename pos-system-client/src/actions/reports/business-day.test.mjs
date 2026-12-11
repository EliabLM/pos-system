// CC-POS-13: "hoy" en dashboard y reportes usa el día de negocio America/Bogota.
// Las acciones se compilan con esbuild y prisma se sustituye por un doble en
// memoria que aplica el filtro de fecha { gte, lte } sobre ventas de prueba.
import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { resolve } from 'node:path';
import { PRISMA_SQL_MOCK } from '../../../test/prisma-sql-mock.mjs';

process.env.TZ = 'UTC'; // como el contenedor de producción

const state = { now: '2026-11-16T04:45:00.000Z' }; // 23:45 Bogotá del 15
const RealDate = Date;
globalThis.Date = class extends RealDate {
  constructor(...args) { super(...(args.length ? args : [state.now])); }
  static now() { return new RealDate(state.now).getTime(); }
};

const sale = (id, iso) => ({ id, saleDate: new RealDate(iso), total: 100, status: 'PAID', isDeleted: false, saleItems: [], salePayments: [] });
const sales = [
  sale('ayer-2330', '2026-11-15T04:30:00.000Z'), // 23:30 Bogotá del 14
  sale('hoy-0005', '2026-11-15T05:05:00.000Z'), // 00:05 Bogotá del 15
  sale('hoy-2000', '2026-11-16T01:00:00.000Z'), // 20:00 Bogotá del 15
  sale('hoy-2330', '2026-11-16T04:30:00.000Z'), // 23:30 Bogotá del 15
  sale('manana-0030', '2026-11-16T05:30:00.000Z'), // 00:30 Bogotá del 16
];
const inRange = (s, range) =>
  (!range?.gte || s.saleDate >= range.gte) && (!range?.lte || s.saleDate <= range.lte) && (!range?.lt || s.saleDate < range.lt);
const match = where => sales.filter(s => inRange(s, where.saleDate) && (!where.status || (where.status.not ? s.status !== where.status.not : s.status === where.status)));
const calls = [];
const rawQueries = [];
const prisma = {
  // Reports aggregate per business day in SQL (#28): the fake records the
  // bound values and answers with the rows a test prepares. The core calls it
  // as a tagged template (#359).
  $queryRaw: async (strings, ...values) => { rawQueries.push({ text: strings.join('?'), values }); return state.rawRows ?? []; },
  sale: {
    aggregate: async ({ where }) => {
      calls.push(where.saleDate);
      const rows = match(where);
      const sum = rows.reduce((acc, s) => acc + s.total, 0);
      return { _count: { id: rows.length }, _sum: { total: rows.length ? sum : null }, _avg: { total: rows.length ? sum / rows.length : null } };
    },
    findMany: async ({ where }) => { calls.push(where.saleDate); return match(where); },
  },
  // The cash card reads payments by their own date (#200): here, one per sale, paid when sold.
  salePayment: {
    groupBy: async ({ where }) => {
      const rows = sales.filter(s => inRange(s, where.paymentDate));
      return rows.length
        ? [{ paymentMethodId: 'cash', _sum: { amount: rows.reduce((acc, s) => acc + s.total, 0) }, _count: { _all: rows.length } }]
        : [];
    },
  },
  paymentMethod: { findMany: async () => [{ id: 'cash', name: 'Efectivo', type: 'CASH' }] },
};
globalThis.__businessDayTest = { prisma };

// El actor es el propietario de org-a: la organización sale de la sesión, no de los parámetros.
const MOCKS = {
  '../utils': 'export const prisma = globalThis.__businessDayTest.prisma;',
  '@pos/core/prisma/client': `${PRISMA_SQL_MOCK} export const Prisma = { sql, raw, empty, join };`,
  '@/lib/auth/actor': `
    export const requireActor = async () => ({ userId: 'admin-a', organizationId: 'org-a', role: 'OWNER', storeId: null });
    export const actorErrorResponse = () => null;`,
};

const load = async entry => {
  const compiled = await build({
    entryPoints: [resolve(entry)], bundle: true, platform: 'node', format: 'esm', write: false,
    plugins: [{ name: 'mock-boundary', setup(plugin) {
      plugin.onResolve({ filter: /^(?:@pos\/core\/prisma\/client|@\/lib\/auth\/actor|\.\.\/utils)$/ }, args => ({ path: args.path, namespace: 'mock' }));
      plugin.onLoad({ filter: /.*/, namespace: 'mock' }, args => ({ loader: 'js', contents: MOCKS[args.path] }));
    } }],
  });
  return import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].text).toString('base64'));
};

const { getDashboardKPIs } = await load('src/actions/dashboard/get-kpis.ts');
const { getCashStatus } = await load('src/actions/dashboard/get-cash-status.ts');
const { getSalesReport } = await load('src/actions/reports/sales-reports.ts');

test('P0 zona horaria: KPIs de hoy incluyen 23:30 Bogotá y excluyen 00:30 del día siguiente', async () => {
  calls.length = 0;
  const res = await getDashboardKPIs();
  assert.equal(res.status, 200);
  assert.equal(res.data.totalTransactions, 3); // 00:05, 20:00 y 23:30 del 15
  assert.equal(calls[0].gte.toISOString(), '2026-11-15T05:00:00.000Z');
  assert.equal(calls[0].lte.toISOString(), '2026-11-16T04:59:59.999Z');
  // Ayer (14 en Bogotá) contiene solo la venta de las 23:30 del 14.
  assert.equal(calls[1].gte.toISOString(), '2026-11-14T05:00:00.000Z');
  assert.equal(res.data.salesChange, 200);
});

test('P0 zona horaria: caja del día YYYY-MM-DD usa el día de Bogotá', async () => {
  const res = await getCashStatus(null, '2026-11-15');
  assert.equal(res.status, 200);
  assert.equal(res.data[0].transactionCount, 3);
  const bad = await getCashStatus(null, 'no-es-fecha');
  assert.equal(bad.status, 400);
});

test('P0 zona horaria: reporte de ventas "hoy" (instante actual) pide el día de Bogotá y lo agrupa en ese día', async () => {
  const now = new Date();
  rawQueries.length = 0;
  state.rawRows = [{ day: '2026-11-15', sales: 3, revenue: 300, items: 0, cost: 0 }];
  const res = await getSalesReport({ dateRange: { startDate: now, endDate: now }, period: 'day' });
  assert.equal(res.status, 200);
  // The SQL reads the whole Bogota day (from 00:00 to 00:00 of the next one) and groups in that zone
  const [query] = rawQueries;
  assert.ok(query.values.includes('2026-11-15T05:00:00.000Z'), query.values.join(' | '));
  assert.ok(query.values.includes('2026-11-16T05:00:00.000Z'));
  assert.match(query.text, /s\.sale_date < \?::timestamptz/);
  assert.ok(query.values.includes('America/Bogota'));
  assert.equal(res.data.summary.totalSales, 3);
  assert.deepEqual(res.data.data.map(d => d.period), ['2026-11-15']);
  assert.equal(res.data.data[0].date.toISOString(), '2026-11-15T05:00:00.000Z');
  // Al día siguiente se pide el 16 de Bogotá.
  state.now = '2026-11-16T12:00:00.000Z';
  rawQueries.length = 0;
  state.rawRows = [{ day: '2026-11-16', sales: 1, revenue: 100, items: 0, cost: 0 }];
  const next = await getSalesReport({ dateRange: { startDate: new Date(), endDate: new Date() }, period: 'day' });
  assert.ok(rawQueries[0].values.includes('2026-11-16T05:00:00.000Z'));
  assert.deepEqual(next.data.data.map(d => [d.period, d.salesCount]), [['2026-11-16', 1]]);
  state.now = '2026-11-16T04:45:00.000Z';
  state.rawRows = undefined;
});
