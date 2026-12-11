import { fromNodeHeaders } from 'better-auth/node';
import type { Request } from 'express';
import { z } from 'zod';
import type { ActorResolver } from '@pos/core/actor';
import {
  getDashboardCashStatus,
  getDashboardKpis,
  getDashboardSalesByPeriod,
  getDashboardStockAlerts,
  getDashboardTopProducts,
} from '@pos/core/dashboard';
import { prisma } from '@pos/core/db';
import { defineRoute } from '../contract/route.js';
import { component } from '../contract/schemas.js';
import { businessDay } from '../reports/report-query.js';
import { validate } from '../shared/infra/http/validate.js';

/**
 * Dashboard (#362): what the web shows on its first screen, for any member. The
 * numbers come from `@pos/core/dashboard`, the same functions the web calls.
 */
const TAG = 'Dashboard';
const ANY_MEMBER = 'Cualquier miembro; el administrador solo ve su tienda';
const cop = (description: string) => z.number().describe(`${description}, en pesos colombianos (COP)`);
const pct = (description: string) => z.number().describe(`${description}, en porcentaje con dos decimales`);

const storeQuery = z.object({
  storeId: z
    .uuid()
    .optional()
    .describe('Solo esta tienda (sin él, todas). El administrador siempre recibe la suya, pida lo que pida'),
});

const dayIndicators = component(
  'DashboardDayIndicators',
  z.object({
    revenue: cop('Total vendido'),
    salesCount: z.int().describe('Número de ventas (las anuladas no cuentan; las a crédito sí)'),
    averageTicket: cop('Venta promedio'),
  }),
  'Indicadores de un día',
);

const kpis = component(
  'DashboardKpis',
  z.object({
    date: z.iso.date().describe('Hoy (AAAA-MM-DD, hora de Colombia)'),
    today: dayIndicators,
    yesterday: dayIndicators,
    change: z
      .object({
        revenue: pct('Cambio del total vendido'),
        salesCount: pct('Cambio del número de ventas'),
        averageTicket: pct('Cambio de la venta promedio'),
      })
      .describe('Hoy contra ayer. Si ayer fue 0 y hoy no, 100'),
  }),
  'Indicadores de hoy comparados con ayer',
);

const salesByPeriodQuery = storeQuery.extend({
  period: z
    .enum(['day', 'week', 'month', 'year'])
    .optional()
    .describe(
      '`day`: las últimas 24 horas, por hora. `week` (por defecto) y `month`: hoy y los 7 o 30 días anteriores, por día. `year`: este mes y los 12 anteriores, por mes',
    ),
  date: businessDay.optional().describe('El gráfico termina este día (AAAA-MM-DD, hora de Colombia). Por defecto, hoy'),
});

const salesByPeriod = component(
  'DashboardSalesByPeriod',
  z.object({
    data: z
      .array(
        z.object({
          period: z
            .string()
            .describe('`AAAA-MM-DD HH:00` con `day`, `AAAA-MM-DD` con `week` y `month`, `AAAA-MM-01` con `year` (hora de Colombia)'),
          revenue: cop('Total vendido'),
          salesCount: z.int(),
          averageTicket: cop('Venta promedio'),
        }),
      )
      .describe('Del más antiguo al más reciente, también los periodos sin ventas'),
  }),
  'Ventas agrupadas por hora, día o mes',
);

const topProductsQuery = storeQuery.extend({
  period: z
    .enum(['today', 'week', 'month', 'year'])
    .optional()
    .describe('Hoy, o hoy y los 7 (por defecto), 30 o 365 días anteriores'),
  limit: z.coerce.number().int().min(1).max(100).optional().describe('Cuántos productos (10 por defecto)'),
});

const topProducts = component(
  'DashboardTopProducts',
  z.object({
    data: z
      .array(
        z.object({
          productId: z.string(),
          productName: z.string(),
          productImage: z.string().nullable().describe('URL de la foto'),
          quantitySold: z.int().describe('Unidades vendidas'),
          totalRevenue: cop('Total vendido del producto'),
          numberOfSales: z.int().describe('Ventas en las que está'),
          percentageOfTotal: pct('Parte de todo lo vendido en el periodo'),
          categoryName: z.string().nullable(),
          brandName: z.string().nullable(),
          currentStock: z.int().describe('Unidades que quedan'),
        }),
      )
      .describe('Del que más vendió al que menos'),
  }),
  'Productos más vendidos',
);

const cashStatusQuery = storeQuery.extend({
  date: businessDay.optional().describe('Lo cobrado este día (AAAA-MM-DD, hora de Colombia). Por defecto, hoy'),
});

const cashStatus = component(
  'DashboardCashStatus',
  z.object({
    date: z.iso.date().describe('El día consultado (hora de Colombia)'),
    data: z
      .array(
        z.object({
          paymentMethodId: z.string(),
          paymentMethodName: z.string(),
          paymentType: z.enum(['CASH', 'CARD', 'TRANSFER', 'CREDIT', 'CHECK', 'OTHER']),
          totalAmount: cop('Lo cobrado'),
          transactionCount: z.int().describe('Pagos recibidos con el medio, abonos incluidos'),
          percentageOfTotal: pct('Parte de todo lo cobrado ese día'),
          averageTransactionAmount: cop('Pago promedio'),
        }),
      )
      .describe('Del que más cobró al que menos. El medio Crédito no sale: es deuda, no dinero'),
  }),
  'Lo cobrado un día por cada medio de pago',
);

const stockAlerts = component(
  'DashboardStockAlerts',
  z.object({
    data: z
      .array(
        z.object({
          productId: z.string(),
          productName: z.string(),
          productImage: z.string().nullable().describe('URL de la foto'),
          currentStock: z.int().describe('Unidades que quedan'),
          minStock: z.int().describe('Stock mínimo'),
          stockDifference: z.int().describe('`currentStock - minStock`: cero o negativo'),
          percentageRemaining: pct('Stock sobre el mínimo (0 si el mínimo es 0)'),
          severity: z
            .enum(['critical', 'warning', 'info'])
            .describe('`critical`: agotado o bajo el 20 % del mínimo; `warning`: bajo el 50 %; `info`: el resto'),
          dailySalesAverage: z.number().describe('Unidades vendidas por día en los últimos 30 días, hoy incluido'),
          daysUntilStockout: z.int().nullable().describe('Días que faltan para agotarse a ese ritmo; `null` si no se vendió'),
          categoryName: z.string().nullable(),
          brandName: z.string().nullable(),
          sku: z.string().nullable(),
          barcode: z.string().nullable(),
        }),
      )
      .describe('Lo más grave primero (y luego lo que tiene menos unidades). Como mucho 50'),
  }),
  'Productos en su stock mínimo o por debajo',
);

export const createDashboardRoutes = (actors: ActorResolver, productImageUrl: (stored: string) => string) => {
  const withImageUrl = <Row extends { productImage: string | null }>(row: Row) => ({
    ...row,
    productImage: row.productImage ? productImageUrl(row.productImage) : null,
  });
  /** First await of every handler: the tenant the actor opens reaches the queries (#26). */
  const member = (req: Request) => actors.requireActor(fromNodeHeaders(req.headers));

  return [
    defineRoute({
      method: 'get',
      path: '/dashboard/kpis',
      operationId: 'getDashboardKpis',
      tag: TAG,
      summary: `Ventas de hoy comparadas con las de ayer. ${ANY_MEMBER}`,
      access: 'session',
      query: storeQuery,
      responses: { 200: { description: 'Los indicadores', schema: kpis } },
    }).handle(async (req) => {
      const actor = await member(req);
      const query = validate(storeQuery, req.query);
      return { status: 200, body: await getDashboardKpis(prisma, actor, query) };
    }),
    defineRoute({
      method: 'get',
      path: '/dashboard/sales-by-period',
      operationId: 'getDashboardSalesByPeriod',
      tag: TAG,
      summary: `Ventas por hora, día o mes, para el gráfico. ${ANY_MEMBER}`,
      access: 'session',
      query: salesByPeriodQuery,
      responses: { 200: { description: 'Las ventas', schema: salesByPeriod } },
    }).handle(async (req) => {
      const actor = await member(req);
      const { period = 'week', date, storeId } = validate(salesByPeriodQuery, req.query);
      const data = await getDashboardSalesByPeriod(prisma, actor, { period, referenceDate: date, storeId });
      return { status: 200, body: { data } };
    }),
    defineRoute({
      method: 'get',
      path: '/dashboard/top-products',
      operationId: 'getDashboardTopProducts',
      tag: TAG,
      summary: `Los productos que más vendieron. ${ANY_MEMBER}`,
      access: 'session',
      query: topProductsQuery,
      responses: { 200: { description: 'Los productos', schema: topProducts } },
    }).handle(async (req) => {
      const actor = await member(req);
      const { period = 'week', limit = 10, storeId } = validate(topProductsQuery, req.query);
      const products = await getDashboardTopProducts(prisma, actor, { period, limit, storeId });
      return { status: 200, body: { data: products.map(withImageUrl) } };
    }),
    defineRoute({
      method: 'get',
      path: '/dashboard/cash-status',
      operationId: 'getDashboardCashStatus',
      tag: TAG,
      summary: `Lo cobrado un día por medio de pago. ${ANY_MEMBER}`,
      access: 'session',
      query: cashStatusQuery,
      responses: { 200: { description: 'La caja del día', schema: cashStatus } },
    }).handle(async (req) => {
      const actor = await member(req);
      const query = validate(cashStatusQuery, req.query);
      const { date, rows } = await getDashboardCashStatus(prisma, actor, query);
      return { status: 200, body: { date, data: rows } };
    }),
    defineRoute({
      method: 'get',
      path: '/dashboard/stock-alerts',
      operationId: 'getDashboardStockAlerts',
      tag: TAG,
      summary: `Alertas de stock, con los días que faltan para agotarse. ${ANY_MEMBER}`,
      access: 'session',
      query: storeQuery,
      responses: { 200: { description: 'Las alertas', schema: stockAlerts } },
    }).handle(async (req) => {
      const actor = await member(req);
      const alerts = await getDashboardStockAlerts(prisma, actor, validate(storeQuery, req.query));
      return { status: 200, body: { data: alerts.map(withImageUrl) } };
    }),
  ];
};
