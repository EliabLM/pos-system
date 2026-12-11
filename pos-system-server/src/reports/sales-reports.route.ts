import { fromNodeHeaders } from 'better-auth/node';
import { z } from 'zod';
import type { ActorResolver } from '@pos/core/actor';
import { prisma } from '@pos/core/db';
import {
  getDetailedSalesReport,
  getSalesByCategoryReport,
  getSalesByPaymentMethodReport,
  getSalesByProductReport,
  getSalesBySellerReport,
} from '@pos/core/sales-reports';
import { defineRoute } from '../contract/route.js';
import { component } from '../contract/schemas.js';
import { readReportQuery, reportQuery, reportRange } from './report-query.js';

/**
 * Reportes de ventas (#359): the five of the web, the owner's only. The numbers
 * come from `@pos/core/sales-reports`, the same functions the web calls.
 */
const TAG = 'Reportes';
const OWNER_ONLY = 'Solo el propietario; el administrador recibe 403';
const cop = (description: string) => z.number().describe(`${description}, en pesos colombianos (COP)`);
const pct = (description: string) => z.number().describe(`${description}, en porcentaje con dos decimales`);

const detailedQuery = reportQuery.extend({
  period: z
    .enum(['day', 'week', 'month', 'year'])
    .optional()
    .describe('Cómo agrupar las filas: por día (por defecto), semana (de lunes a domingo), mes o año'),
});

const salesReport = component(
  'SalesReport',
  z.object({
    summary: z.object({
      totalSales: z.int().describe('Número de ventas (las anuladas no cuentan; las a crédito sí)'),
      totalRevenue: cop('Total vendido'),
      totalCost: cop('Costo de lo vendido, con el costo actual de cada producto'),
      totalProfit: cop('Utilidad: vendido menos costo'),
      profitMargin: pct('Utilidad sobre lo vendido'),
      averageTicket: cop('Venta promedio'),
      totalItems: z.int().describe('Unidades vendidas'),
    }),
    data: z
      .array(
        z.object({
          period: z.iso.date().describe('Primer día del periodo (AAAA-MM-DD, hora de Colombia)'),
          salesCount: z.int(),
          revenue: cop('Total vendido'),
          cost: cop('Costo'),
          profit: cop('Utilidad'),
          profitMargin: pct('Utilidad sobre lo vendido'),
          itemsSold: z.int().describe('Unidades vendidas'),
        }),
      )
      .describe('Una fila por periodo con ventas, del más antiguo al más reciente'),
  }),
  'Reporte detallado de ventas: totales del rango y una fila por periodo',
);

const productRows = component(
  'SalesByProductReport',
  z.object({
    data: z
      .array(
        z.object({
          productId: z.string(),
          productName: z.string(),
          quantity: z.int().describe('Unidades vendidas'),
          revenue: cop('Total vendido'),
          cost: cop('Costo, con el costo actual del producto'),
          profit: cop('Utilidad'),
          profitMargin: pct('Utilidad sobre lo vendido'),
          category: z.string().nullable(),
          brand: z.string().nullable(),
          unitMeasure: z.string().nullable().describe('Abreviatura de la unidad de medida'),
          volume: z.number().nullable().describe('Volumen en ml (licorera)'),
          alcoholGrade: z.number().nullable().describe('Grado de alcohol en % (licorera)'),
          size: z.string().nullable().describe('Talla (zapatería)'),
          color: z.string().nullable().describe('Color (zapatería)'),
        }),
      )
      .describe('Productos vendidos, del que más vendió al que menos'),
  }),
  'Ventas por producto',
);

const categoryQuery = reportQuery.extend({
  categoryId: z.uuid().optional().describe('Solo esta categoría'),
});

const categoryRows = component(
  'SalesByCategoryReport',
  z.object({
    data: z
      .array(
        z.object({
          categoryId: z.string().nullable().describe('`null`: los productos sin categoría'),
          categoryName: z.string(),
          salesCount: z.int().describe('Ventas con al menos un producto de la categoría'),
          revenue: cop('Total vendido'),
          cost: cop('Costo'),
          profit: cop('Utilidad'),
          profitMargin: pct('Utilidad sobre lo vendido'),
          percentage: pct('Parte del total vendido de todas las categorías'),
        }),
      )
      .describe('Categorías, de la que más vendió a la que menos'),
  }),
  'Ventas por categoría',
);

const paymentQuery = reportQuery.extend({
  paymentMethodId: z.uuid().optional().describe('Solo este medio de pago'),
});

const paymentRows = component(
  'SalesByPaymentMethodReport',
  z.object({
    data: z
      .array(
        z.object({
          paymentMethodId: z.string(),
          paymentMethodName: z.string(),
          paymentType: z.enum(['CASH', 'CARD', 'TRANSFER', 'CREDIT', 'CHECK', 'OTHER']),
          transactionCount: z.int().describe('Pagos recibidos con el medio, abonos incluidos'),
          totalAmount: cop('Lo cobrado'),
          averageTicket: cop('Pago promedio'),
          percentage: pct('Parte de todo lo cobrado'),
        }),
      )
      .describe(
        'Lo cobrado por medio de pago, del mayor al menor. Cada pago cuenta el día en que se pagó, no el de la venta, y el medio Crédito no cuenta: es deuda, no dinero',
      ),
  }),
  'Ventas por medio de pago',
);

const sellerRows = component(
  'SalesBySellerReport',
  z.object({
    data: z
      .array(
        z.object({
          sellerId: z.string(),
          sellerName: z.string(),
          salesCount: z.int(),
          totalRevenue: cop('Total vendido'),
          averageTicket: cop('Venta promedio'),
          totalItems: z.int().describe('Unidades vendidas'),
        }),
      )
      .describe('Vendedores, del que más vendió al que menos'),
  }),
  'Ventas por vendedor: el vendedor atribuido a cada venta, no quien la registró',
);

export const createSalesReportRoutes = (actors: ActorResolver) => {
  /** First await of every handler: the tenant the actor opens reaches the queries (#26). */
  const owner = (req: Parameters<typeof fromNodeHeaders>[0]) =>
    actors.requireActor(fromNodeHeaders(req), { roles: ['OWNER'] });

  return [
    defineRoute({
      method: 'get',
      path: '/reports/sales/detailed',
      operationId: 'getSalesReport',
      tag: TAG,
      summary: `Reporte detallado de ventas: totales y una fila por día, semana, mes o año. ${OWNER_ONLY}`,
      access: 'session',
      query: detailedQuery,
      responses: { 200: { description: 'El reporte', schema: salesReport } },
    }).handle(async (req) => {
      const actor = await owner(req.headers);
      const query = readReportQuery(detailedQuery, req.query);
      const report = await getDetailedSalesReport(prisma, actor, { ...reportRange(query), period: query.period });
      return {
        status: 200,
        body: { summary: report.summary, data: report.data.map(({ date: _date, ...row }) => row) },
      };
    }),
    defineRoute({
      method: 'get',
      path: '/reports/sales/by-product',
      operationId: 'getSalesByProductReport',
      tag: TAG,
      summary: `Ventas por producto: unidades, total, costo y utilidad. ${OWNER_ONLY}`,
      access: 'session',
      query: reportQuery,
      responses: { 200: { description: 'El reporte', schema: productRows } },
    }).handle(async (req) => {
      const actor = await owner(req.headers);
      const query = readReportQuery(reportQuery, req.query);
      return { status: 200, body: { data: await getSalesByProductReport(prisma, actor, reportRange(query)) } };
    }),
    defineRoute({
      method: 'get',
      path: '/reports/sales/by-category',
      operationId: 'getSalesByCategoryReport',
      tag: TAG,
      summary: `Ventas por categoría de producto. ${OWNER_ONLY}`,
      access: 'session',
      query: categoryQuery,
      responses: { 200: { description: 'El reporte', schema: categoryRows } },
    }).handle(async (req) => {
      const actor = await owner(req.headers);
      const query = readReportQuery(categoryQuery, req.query);
      const data = await getSalesByCategoryReport(prisma, actor, { ...reportRange(query), categoryId: query.categoryId });
      return { status: 200, body: { data } };
    }),
    defineRoute({
      method: 'get',
      path: '/reports/sales/by-payment-method',
      operationId: 'getSalesByPaymentMethodReport',
      tag: TAG,
      summary: `Lo cobrado por medio de pago, por el día del pago. ${OWNER_ONLY}`,
      access: 'session',
      query: paymentQuery,
      responses: { 200: { description: 'El reporte', schema: paymentRows } },
    }).handle(async (req) => {
      const actor = await owner(req.headers);
      const query = readReportQuery(paymentQuery, req.query);
      const data = await getSalesByPaymentMethodReport(prisma, actor, {
        ...reportRange(query),
        paymentMethodId: query.paymentMethodId,
      });
      return { status: 200, body: { data } };
    }),
    defineRoute({
      method: 'get',
      path: '/reports/sales/by-seller',
      operationId: 'getSalesBySellerReport',
      tag: TAG,
      summary: `Ventas por vendedor atribuido. ${OWNER_ONLY}`,
      access: 'session',
      query: reportQuery,
      responses: { 200: { description: 'El reporte', schema: sellerRows } },
    }).handle(async (req) => {
      const actor = await owner(req.headers);
      const query = readReportQuery(reportQuery, req.query);
      return { status: 200, body: { data: await getSalesBySellerReport(prisma, actor, reportRange(query)) } };
    }),
  ];
};
