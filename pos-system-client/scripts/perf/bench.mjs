#!/usr/bin/env node
/**
 * Mide listados y reportes contra una base sembrada con
 * `pos-system-server/scripts/db/perf-seed.sql` (#28). Llama las server actions
 * reales con Prisma real; solo la sesión se reemplaza por el propietario demo.
 *
 *   DATABASE_URL=postgresql://…/pos_big node scripts/perf/bench.mjs [repeticiones]
 *
 * Imprime una tabla Markdown con la mediana en ms de cada consulta. Nunca la
 * corras contra producción: `createSale` escribe una venta.
 */
import { build } from 'esbuild';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const url = process.env.DATABASE_URL ?? '';
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(url)) {
  console.error('bench: DATABASE_URL debe apuntar a localhost');
  process.exit(1);
}
const runs = Number(process.argv[2] ?? 5);
const root = resolve(import.meta.dirname, '../..');
const prismaEntry = join(root, 'src/generated/prisma/index.js');

const actorMock = `
  export class ActorError extends Error {
    constructor(code, message) { super(message ?? code); this.name = 'ActorError'; this.status = code === 'UNAUTHENTICATED' ? 401 : 403; }
  }
  export const ACTIVE_MEMBERSHIP_WHERE = {};
  export const ACTIVE_MEMBERSHIP_ORDER = {};
  export const getActor = async () => globalThis.__benchActor;
  export const requireActor = async () => globalThis.__benchActor;
  export const actorErrorResponse = (error) => { throw error; };`;

const entry = `
  export * as sale from '@/actions/sale/sale.actions';
  export * as purchase from '@/actions/purchase/purchase.actions';
  export * as stock from '@/actions/stock-movement/stock-movement.actions';
  export * as customer from '@/actions/customer/customer.actions';
  export * as reports from '@/actions/reports';
  export * as dashboard from '@/actions/dashboard';
  export { prisma } from '@/lib/db';`;

const dir = mkdtempSync(join(tmpdir(), 'pos-bench-'));
const outfile = join(dir, 'bench-bundle.mjs');
await build({
  stdin: { contents: entry, resolveDir: root, loader: 'ts' },
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile,
  logLevel: 'error',
  tsconfig: join(root, 'tsconfig.json'),
  banner: { js: `import { createRequire as __cr } from 'node:module'; const require = __cr(${JSON.stringify(prismaEntry)});` },
  plugins: [
    {
      name: 'bench-boundary',
      setup(plugin) {
        plugin.onResolve({ filter: /^@\/lib\/auth\/actor$/ }, () => ({ path: 'actor', namespace: 'mock' }));
        plugin.onLoad({ filter: /.*/, namespace: 'mock' }, () => ({ contents: actorMock, loader: 'js' }));
        plugin.onResolve({ filter: /^@\/generated\/prisma$/ }, () => ({ path: prismaEntry, external: true }));
        plugin.onResolve({ filter: /^server-only$/ }, () => ({ path: 'server-only', namespace: 'empty' }));
        plugin.onLoad({ filter: /.*/, namespace: 'empty' }, () => ({ contents: '', loader: 'js' }));
      },
    },
  ],
});
writeFileSync(join(dir, 'package.json'), '{"type":"module"}');
const m = await import(pathToFileURL(outfile).href);
rmSync(dir, { recursive: true, force: true });
const { prisma } = m;

// Propietario demo y su turno abierto (los que usa perf-seed.sql).
const [ctx] = await prisma.$queryRaw`
  SELECT u.id::text AS "userId", s.organization_id::text AS "organizationId", cr.store_id::text AS "storeId",
         (SELECT id::text FROM sellers WHERE organization_id = s.organization_id AND is_active AND NOT is_deleted ORDER BY id LIMIT 1) AS "sellerId",
         (SELECT id::text FROM payment_methods WHERE organization_id = s.organization_id AND type = 'CASH' AND NOT is_deleted LIMIT 1) AS "cashId",
         (SELECT id::text FROM customers WHERE organization_id = s.organization_id AND email LIKE 'perf1@%' LIMIT 1) AS "customerId"
  FROM users u
  JOIN cash_shifts sh ON sh.opened_by_id = u.id AND sh.status = 'OPEN'
  JOIN cash_registers cr ON cr.id = sh.cash_register_id
  JOIN stores s ON s.id = cr.store_id
  WHERE u.email = 'propietario@pos.test' LIMIT 1`;
globalThis.__benchActor = { userId: ctx.userId, organizationId: ctx.organizationId, role: 'OWNER', storeId: null };
const products = await prisma.product.findMany({
  where: { organizationId: ctx.organizationId, sku: { startsWith: 'PERF-' } },
  select: { id: true },
  take: 10,
});

const today = new Date().toISOString().slice(0, 10);
const yearAgo = new Date(Date.now() - 365 * 86_400_000).toISOString().slice(0, 10);
const year = { dateRange: { startDate: yearAgo, endDate: today }, period: 'month' };
const fin = { startDate: yearAgo, endDate: today };

const cases = {
  'Listado ventas (pág. 1)': () => m.sale.getSales(undefined, false, { page: 1, limit: 50 }),
  'Ventas pendientes': () => m.sale.getPendingSales(),
  'Listado compras (pág. 1)': () => m.purchase.getPurchases(undefined, false, { page: 1, limit: 50 }),
  'Compras recibidas': () => m.purchase.getReceivedPurchases(),
  'Listado movimientos (pág. 1)': () => m.stock.getStockMovements(undefined, { page: 1, limit: 50 }),
  'Movimientos por rango (1 año)': () => m.stock.getStockMovementsByDateRange(new Date(yearAgo), new Date()),
  'Listado clientes (pág. 1)': () => m.customer.getCustomers(undefined, false, { page: 1, limit: 50 }),
  'Dashboard KPIs': () => m.dashboard.getDashboardKPIs(),
  'Dashboard ventas por periodo (año)': () => m.dashboard.getSalesByPeriod('year'),
  'Dashboard top productos (año)': () => m.dashboard.getTopProducts('year'),
  'Reporte ventas (1 año)': () => m.reports.getSalesReport(year),
  'Ventas por producto (1 año)': () => m.reports.getSalesByProduct(year),
  'Ventas por categoría (1 año)': () => m.reports.getSalesByCategory(year),
  'Ventas por medio de pago (1 año)': () => m.reports.getSalesByPayment(year),
  'Ventas por vendedor (1 año)': () => m.reports.getSalesBySeller(year),
  'Movimientos de inventario (1 año)': () => m.reports.getStockMovementsReport(year),
  'Rotación de inventario (1 año)': () => m.reports.getInventoryRotationReport(year),
  'Resumen de clientes (1 año)': () => m.reports.getCustomerSummary(year),
  'Top clientes (1 año)': () => m.reports.getTopCustomers(year),
  'Segmentos de clientes (1 año)': () => m.reports.getCustomerSegments(year),
  'Retención de clientes (1 año)': () => m.reports.getCustomerRetention(year),
  'Cohortes (1 año)': () => m.reports.getCohortAnalysis(year),
  'Actividad de clientes (1 año)': () => m.reports.getCustomerActivitySegments(year),
  'Pérdidas y ganancias (1 año)': () => m.reports.getProfitLossReport(fin),
  'Rentabilidad (1 año)': () => m.reports.getProfitabilityReport(fin),
  'Flujo de caja (1 año)': () => m.reports.getCashFlowReport(fin),
  'Crear venta de 10 ítems': () =>
    m.sale.createSale({
      saleData: { storeId: ctx.storeId, sellerId: ctx.sellerId, status: 'PAID' },
      saleItems: products.map((p) => ({ productId: p.id, quantity: 1 })),
    }),
};

const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const sizeOf = (value) => JSON.stringify(value ?? null).length;

console.log('| Consulta | Mediana (ms) | Respuesta (KB) |');
console.log('|---|---:|---:|');
for (const [name, fn] of Object.entries(cases)) {
  await fn(); // calienta conexión y planes
  const times = [];
  let size = 0;
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now();
    const result = await fn();
    times.push(performance.now() - t0);
    if (result.status >= 400) throw new Error(`${name}: ${result.status} ${result.message}`);
    size = sizeOf(result.data);
  }
  console.log(`| ${name} | ${median(times).toFixed(0)} | ${(size / 1024).toFixed(0)} |`);
}
await prisma.$disconnect();
