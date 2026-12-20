import { fromNodeHeaders } from 'better-auth/node';
import { z } from 'zod';
import type { ActorResolver } from '@pos/core/actor';
import { prisma } from '@pos/core/db';
import { getCashFlowReport, getProfitLossReport, getProfitabilityReport } from '@pos/core/financial-reports';
import { defineRoute } from '../contract/route.js';
import { component } from '../contract/schemas.js';
import { readReportQuery, reportQuery, reportRange } from './report-query.js';

const TAG = 'Reportes';
const OWNER_ONLY = 'Solo el propietario; el administrador recibe 403';
const GROUPING =
  'Una fila por periodo según el largo del rango: por día hasta 8 días, por semana (de lunes a domingo) hasta 61 y por mes hasta 366; por año con 367';
const cop = (description: string) => z.number().describe(`${description}, en pesos colombianos (COP)`);
const pct = (description: string) => z.number().describe(`${description}, en porcentaje con dos decimales`);
const period = z.iso.date().describe('Primer día del periodo (AAAA-MM-DD, hora de Colombia)');

const cashFlowReport = component(
  'CashFlowReport',
  z.object({
    summary: z.object({
      cashInflows: cop('Lo cobrado'),
      cashOutflows: cop(
        'Salidas: los gastos no borrados del rango, por la fecha del gasto. Con `storeId`, solo los de esa tienda, sin los de todo el negocio. Las compras, los retiros de caja y las devoluciones no cuentan',
      ),
      netCashFlow: cop('Entradas menos salidas'),
      cashByMethod: z
        .array(z.object({ method: z.string().describe('Nombre del medio de pago'), amount: cop('Lo cobrado') }))
        .describe('Lo cobrado con cada medio de pago, del mayor al menor'),
      outflowsByMethod: z
        .array(z.object({ method: z.string().describe('Nombre del medio de pago'), amount: cop('Lo gastado') }))
        .describe('Lo gastado con cada medio de pago, del mayor al menor'),
    }),
    data: z
      .array(z.object({ period, inflows: cop('Entradas'), outflows: cop('Salidas'), net: cop('Neto') }))
      .describe(`${GROUPING}. Solo los periodos con pagos o gastos, del más antiguo al más reciente`),
  }),
  'Flujo de caja: cada pago cuenta el día en que se pagó y el medio Crédito no cuenta, porque es deuda; cada gasto cuenta el día del gasto',
);

const profitLossReport = component(
  'ProfitLossReport',
  z.object({
    summary: z.object({
      totalRevenue: cop('Total vendido (las ventas anuladas no cuentan; las a crédito sí)'),
      costOfGoodsSold: cop('Costo de lo vendido, con el costo que cada producto tenía al venderse'),
      grossProfit: cop('Ganancia bruta: vendido menos costo'),
      grossMargin: pct('Ganancia bruta sobre lo vendido'),
      operatingExpenses: cop(
        'Gastos de operación: los gastos no borrados del rango, por la fecha del gasto. Con `storeId`, solo los de esa tienda, sin los de todo el negocio. Las compras de mercancía no cuentan',
      ),
      expensesByCategory: z
        .array(
          z.object({
            categoryId: z.string().describe('Categoría de gasto, también si está desactivada'),
            categoryName: z.string(),
            amount: cop('Gastado en la categoría'),
          }),
        )
        .describe('Los gastos de operación por categoría, de la mayor a la menor'),
      netProfit: cop('Ganancia neta: ganancia bruta menos gastos de operación'),
      netMargin: pct('Ganancia neta sobre lo vendido'),
    }),
    data: z
      .array(
        z.object({
          period,
          revenue: cop('Total vendido'),
          cogs: cop('Costo de lo vendido'),
          grossProfit: cop('Ganancia bruta'),
          operatingExpenses: cop('Gastos de operación'),
          netProfit: cop('Ganancia neta'),
        }),
      )
      .describe(`${GROUPING}. Solo los periodos con ventas o gastos, del más antiguo al más reciente`),
  }),
  'Pérdidas y ganancias: totales del rango y una fila por periodo',
);

const amounts = {
  revenue: cop('Total vendido'),
  cost: cop('Costo, con el costo que cada producto tenía al venderse'),
  profit: cop('Ganancia'),
  margin: pct('Ganancia sobre lo vendido'),
};

const profitabilityReport = component(
  'ProfitabilityReport',
  z.object({
    byProduct: z
      .array(z.object({ productId: z.string(), productName: z.string(), ...amounts, units: z.int().describe('Unidades vendidas') }))
      .describe('Productos vendidos, del de mayor margen al de menor'),
    byCategory: z
      .array(
        z.object({
          categoryId: z.string().nullable().describe('`null`: los productos sin categoría'),
          categoryName: z.string(),
          ...amounts,
        }),
      )
      .describe('Categorías, de la que más vendió a la que menos'),
    summary: z.object({
      averageMargin: pct('Promedio de los márgenes de los productos'),
      topMarginProduct: z.string().nullable().describe('El de mayor margen; `null` si no hubo ventas'),
      topRevenueProduct: z.string().nullable().describe('El que más vendió; `null` si no hubo ventas'),
    }),
  }),
  'Rentabilidad por producto y por categoría',
);

export const createFinancialReportRoutes = (actors: ActorResolver) => {
  const owner = (req: Parameters<typeof fromNodeHeaders>[0]) =>
    actors.requireActor(fromNodeHeaders(req), { roles: ['OWNER'] });

  return [
    defineRoute({
      method: 'get',
      path: '/reports/financial/cash-flow',
      operationId: 'getCashFlowReport',
      tag: TAG,
      summary: `Flujo de caja: entradas, salidas (gastos) y neto por periodo y por medio de pago. ${OWNER_ONLY}`,
      access: 'session',
      query: reportQuery,
      responses: { 200: { description: 'El reporte', schema: cashFlowReport } },
    }).handle(async (req) => {
      const actor = await owner(req.headers);
      const query = readReportQuery(reportQuery, req.query);
      return { status: 200, body: await getCashFlowReport(prisma, actor, reportRange(query)) };
    }),
    defineRoute({
      method: 'get',
      path: '/reports/financial/profit-loss',
      operationId: 'getProfitLossReport',
      tag: TAG,
      summary: `Pérdidas y ganancias: vendido, costo, gastos de operación y ganancia, en total y por periodo. ${OWNER_ONLY}`,
      access: 'session',
      query: reportQuery,
      responses: { 200: { description: 'El reporte', schema: profitLossReport } },
    }).handle(async (req) => {
      const actor = await owner(req.headers);
      const query = readReportQuery(reportQuery, req.query);
      return { status: 200, body: await getProfitLossReport(prisma, actor, reportRange(query)) };
    }),
    defineRoute({
      method: 'get',
      path: '/reports/financial/profitability',
      operationId: 'getProfitabilityReport',
      tag: TAG,
      summary: `Rentabilidad por producto y por categoría. ${OWNER_ONLY}`,
      access: 'session',
      query: reportQuery,
      responses: { 200: { description: 'El reporte', schema: profitabilityReport } },
    }).handle(async (req) => {
      const actor = await owner(req.headers);
      const query = readReportQuery(reportQuery, req.query);
      return { status: 200, body: await getProfitabilityReport(prisma, actor, reportRange(query)) };
    }),
  ];
};
