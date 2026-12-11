import { z } from 'zod';
import { addDaysToBusinessDay, businessDayKey, businessDayStart } from '@pos/core/business-day';
import { prisma } from '@pos/core/db';
import { RuleError } from '@pos/core/errors';
import { findSalesStore } from '@pos/core/sales-day';
import {
  getDetailedSalesReport,
  getSalesByPaymentMethodReport,
  getSalesByProductReport,
  getSalesBySellerReport,
  type SalesReportFilters,
} from '@pos/core/sales-reports';
import type { Actor } from '@pos/core/actor-error';
import { businessDay, LONG_RANGE_MESSAGE, MAX_REPORT_SPAN_DAYS, REVERSED_RANGE_MESSAGE } from '../../reports/report-query.js';
import { bogotaDay, cop } from '../format.js';
import { defineTool } from '../tool.js';

/**
 * The sales reports through the assistant (#364): the totals of a period and
 * what makes them up. The numbers are those of `/api/v1/reports/sales`.
 */
const OWNER_ONLY =
  'El resumen de ventas es solo para el propietario. Puedo decirte cuánto se ha vendido hoy en tu tienda.';

const group = z.object({
  name: z.string().describe('El producto, el vendedor o el medio de pago'),
  amount: z.number().describe('Lo vendido, o lo cobrado si es un medio de pago, en COP'),
  units: z.int().optional().describe('Unidades vendidas; por producto y por vendedor'),
  profit: z.number().optional().describe('Utilidad en COP; por producto'),
  salesCount: z.int().optional().describe('Ventas; por vendedor'),
  paymentsCount: z.int().optional().describe('Pagos recibidos, abonos incluidos; por medio de pago'),
});
type Group = z.output<typeof group>;

const groupByInput = z.enum(['product', 'seller', 'payment_method']);

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Each way of splitting the period: the report it reads and how a row is said. */
const GROUPINGS: Record<
  z.output<typeof groupByInput>,
  {
    rows: (actor: Actor, filters: SalesReportFilters) => Promise<Group[]>;
    detail: (row: Group) => string;
  }
> = {
  product: {
    rows: async (actor, filters) =>
      (await getSalesByProductReport(prisma, actor, filters)).map((row) => ({
        name: row.productName,
        amount: row.revenue,
        units: row.quantity,
        profit: row.profit,
      })),
    detail: (row) => count(row.units ?? 0, 'unidad', 'unidades'),
  },
  seller: {
    rows: async (actor, filters) =>
      (await getSalesBySellerReport(prisma, actor, filters)).map((row) => ({
        name: row.sellerName,
        amount: row.totalRevenue,
        salesCount: row.salesCount,
        units: row.totalItems,
      })),
    detail: (row) => count(row.salesCount ?? 0, 'venta', 'ventas'),
  },
  payment_method: {
    rows: async (actor, filters) =>
      (await getSalesByPaymentMethodReport(prisma, actor, filters)).map((row) => ({
        name: row.paymentMethodName,
        amount: row.totalAmount,
        paymentsCount: row.transactionCount,
      })),
    detail: (row) => count(row.paymentsCount ?? 0, 'pago', 'pagos'),
  },
};

const HEADING = { product: 'Por producto:', seller: 'Por vendedor:' } as const;

/** The days asked for; without them, this month until today. */
function periodOf(from: string | undefined, to: string | undefined) {
  const last = to ?? businessDayKey(new Date());
  const first = from ?? `${last.slice(0, 7)}-01`;
  if (first > last) throw new RuleError('INVALID', REVERSED_RANGE_MESSAGE);
  if (addDaysToBusinessDay(first, MAX_REPORT_SPAN_DAYS) < last) throw new RuleError('INVALID', LONG_RANGE_MESSAGE);
  return { from: first, to: last };
}

export const salesSummaryTool = defineTool({
  name: 'resumen_ventas',
  title: 'Resumen de ventas',
  description:
    'Resume las ventas de un periodo: total, número de ventas, venta promedio, unidades y utilidad, y el desglose ' +
    'por producto, por vendedor o por medio de pago. Úsala cuando pregunten cuánto se vendió en un periodo, qué fue ' +
    'lo que más se vendió, quién vendió más o cómo pagaron. Por medio de pago cuenta lo cobrado en el periodo ' +
    '(abonos incluidos), que puede no coincidir con lo vendido. Solo para el propietario.',
  access: 'read',
  input: z.object({
    from: businessDay.optional().describe('Primer día, en Colombia (AAAA-MM-DD). Sin él, el 1 del mes de `to`'),
    to: businessDay.optional().describe('Último día, incluido (AAAA-MM-DD). Sin él, hoy'),
    groupBy: groupByInput.default('product').describe('Cómo desglosar: por producto, vendedor o medio de pago'),
    store: z.string().trim().min(1).max(100).optional().describe('Nombre de una tienda, solo si la persona pide una'),
    limit: z.number().int().min(1).max(50).default(10).describe('Cuántas filas del desglose traer (máximo 50)'),
  }),
  output: z.object({
    from: z.string().describe('Primer día (AAAA-MM-DD)'),
    to: z.string().describe('Último día (AAAA-MM-DD)'),
    store: z.string().nullable().describe('La tienda de las cifras; `null` si son todas'),
    total: z.number().describe('Total vendido en COP, sin las anuladas'),
    salesCount: z.int(),
    averageTicket: z.number().describe('Venta promedio en COP'),
    itemsSold: z.int().describe('Unidades vendidas'),
    profit: z.number().describe('Utilidad en COP: vendido menos el costo actual de los productos'),
    groupBy: groupByInput,
    groups: z.array(group).describe('El desglose, del mayor al menor'),
    groupCount: z.int().describe('Cuántas filas tiene el desglose completo'),
    collected: z.number().optional().describe('Todo lo cobrado en el periodo, en COP; solo por medio de pago'),
  }),
  run: async ({ actor }, { from, to, groupBy, store: storeName, limit }) => {
    if (actor.role !== 'OWNER') throw new RuleError('FORBIDDEN', OWNER_ONLY);
    const period = periodOf(from, to);
    const store = await findSalesStore(prisma, actor, storeName);
    const filters = { startDate: period.from, endDate: period.to, storeId: store?.id };
    const { summary } = await getDetailedSalesReport(prisma, actor, filters);
    const grouping = GROUPINGS[groupBy];
    const rows = await grouping.rows(actor, filters);
    const groups = rows.slice(0, limit);
    const collected =
      groupBy === 'payment_method' ? Number(rows.reduce((sum, row) => sum + row.amount, 0).toFixed(2)) : undefined;

    const days =
      period.from === period.to
        ? bogotaDay(businessDayStart(period.from))
        : `Del ${bogotaDay(businessDayStart(period.from))} al ${bogotaDay(businessDayStart(period.to))}`;
    const lines = [`${days}${store ? ` en ${store.name}` : ''}.`];
    lines.push(
      summary.totalSales === 0
        ? 'No hubo ventas.'
        : `Vendiste ${cop(summary.totalRevenue)} en ${count(summary.totalSales, 'venta', 'ventas')} ` +
            `(promedio ${cop(summary.averageTicket)}). Utilidad: ${cop(summary.totalProfit)}.`,
    );
    // A period without sales may still have collected older ones.
    if (rows.length > 0) {
      lines.push(
        groupBy === 'payment_method' ? `Cobrado por medio de pago: ${cop(collected ?? 0)}.` : HEADING[groupBy],
        ...groups.map((row) => `- ${row.name}: ${cop(row.amount)} (${grouping.detail(row)})`),
      );
      const rest = rows.length - groups.length;
      if (rest > 0) lines.push(`Hay ${rest} más sin mostrar.`);
    }

    return {
      text: lines.join('\n'),
      data: {
        ...period,
        store: store?.name ?? null,
        total: summary.totalRevenue,
        salesCount: summary.totalSales,
        averageTicket: summary.averageTicket,
        itemsSold: summary.totalItems,
        profit: summary.totalProfit,
        groupBy,
        groups,
        groupCount: rows.length,
        ...(collected === undefined ? {} : { collected }),
      },
    };
  },
});
