import { fromNodeHeaders } from 'better-auth/node';
import { z } from 'zod';
import type { ActorResolver } from '@pos/core/actor';
import { toBusinessDay } from '@pos/core/business-day';
import {
  getCustomerActivityReport,
  getCustomerCohortReport,
  getCustomerRetentionReport,
  getCustomerSegmentsReport,
  getCustomerSummaryReport,
  getTopCustomersReport,
} from '@pos/core/customer-reports';
import { prisma } from '@pos/core/db';
import { defineRoute } from '../contract/route.js';
import { component } from '../contract/schemas.js';
import { validate } from '../shared/infra/http/validate.js';
import { readReportQuery, reportQuery, reportRange } from './report-query.js';

/**
 * Reportes de clientes (#361): the ones of the web, the owner's only. The
 * numbers come from `@pos/core/customer-reports`, the same functions the web
 * calls.
 */
const TAG = 'Reportes';
const OWNER_ONLY = 'Solo el propietario; el administrador recibe 403';
const cop = (description: string) => z.number().describe(`${description}, en pesos colombianos (COP)`);
const pct = (description: string) => z.number().describe(`${description}, en porcentaje con dos decimales`);

const customerQuery = reportQuery.extend({
  storeId: z.uuid().optional().describe('Solo las compras en esta tienda'),
});

const summary = component(
  'CustomerSummaryReport',
  z.object({
    totalCustomers: z.int().describe('Clientes del negocio'),
    activeCustomers: z.int().describe('Clientes con al menos una compra en el rango'),
    newCustomers: z
      .int()
      .describe('Clientes creados en el rango. No es el `newCustomers` de la retención, que cuenta compras'),
    totalPurchases: z.int().describe('Ventas a clientes en el rango (las anuladas no cuentan; las a crédito sí)'),
    averagePurchaseValue: cop('Compra promedio'),
    customerLifetimeValue: cop('Lo vendido a clientes dividido entre los clientes activos'),
  }),
  'Resumen de clientes',
);

const topRows = component(
  'TopCustomersReport',
  z.object({
    data: z
      .array(
        z.object({
          customerId: z.string(),
          customerName: z.string(),
          email: z.string().nullable(),
          totalPurchases: z.int().describe('Compras en el rango'),
          totalSpent: cop('Lo que compró'),
          averageTicket: cop('Compra promedio'),
          lastPurchaseDay: z.iso.date().describe('Día de su última compra (AAAA-MM-DD, hora de Colombia)'),
          frequency: z.number().describe('Compras por cada 30 días del rango, con dos decimales'),
        }),
      )
      .describe('Clientes que compraron en el rango, del que más gastó al que menos'),
  }),
  'Mejores clientes',
);

const segmentRows = component(
  'CustomerSegmentsReport',
  z.object({
    data: z
      .array(
        z.object({
          segment: z.enum(['VIP', 'Premium', 'Regular', 'Ocasional']),
          customerCount: z.int(),
          totalRevenue: cop('Lo que compró el segmento'),
          averageSpent: cop('Lo que compró en promedio cada cliente'),
          percentage: pct('Parte de lo comprado por todos los segmentos'),
        }),
      )
      .describe(
        'Los 4 segmentos, o ninguno si nadie compró. Ordenados por gasto, VIP es el 10 % de los clientes, Premium el 20 % siguiente, Regular el 40 % siguiente (cada uno al menos un cliente) y Ocasional el resto',
      ),
  }),
  'Segmentos de clientes por gasto',
);

const retention = component(
  'CustomerRetentionReport',
  z.object({
    retentionRate: pct('Clientes activos sobre todos los clientes'),
    churnRate: pct('Tasa de abandono: lo que falta para 100'),
    activeCustomers: z.int().describe('Su última compra del rango fue hace 30 días o menos, contados desde hoy'),
    inactiveCustomers: z.int().describe('Todos los demás, hayan comprado o no'),
    newCustomers: z
      .int()
      .describe('Con una sola compra en el rango. No es el `newCustomers` del resumen, que cuenta los clientes creados'),
    returningCustomers: z.int().describe('Con más de una compra en el rango'),
    averageDaysBetweenPurchases: z.number().describe('Días entre compras de los recurrentes, con un decimal'),
  }),
  'Retención de clientes',
);

const activityRows = component(
  'CustomerActivityReport',
  z.object({
    data: z
      .array(
        z.object({
          segment: z.string().describe('Nombre del grupo'),
          customerCount: z.int(),
          percentage: pct('Parte de todos los clientes'),
          averageSpent: cop('Lo que gastó en el rango cada cliente, en promedio'),
          daysSinceLastPurchase: z
            .int()
            .nullable()
            .describe('Referencia fija del grupo (su punto medio), no un promedio; `null` en los que no compraron'),
        }),
      )
      .describe('Los 5 grupos según los días desde la última compra: 0-30, 30-90, 90-180, más de 180 y sin compras en el rango'),
  }),
  'Clientes por actividad',
);

/** Cohorts read the whole history: only the store filters them. */
const cohortQuery = customerQuery.pick({ storeId: true });

const cohortRows = component(
  'CustomerCohortsReport',
  z.object({
    data: z
      .array(
        z.object({
          cohortMonth: z
            .string()
            .describe('Mes de la primera compra (AAAA-MM, hora de Colombia); con `storeId`, de la primera compra en esa tienda'),
          cohortSize: z.int().describe('Clientes que compraron por primera vez ese mes'),
          retentionByMonth: z
            .array(
              z.object({
                month: z.int().describe('Meses después de la primera compra; 0 es el mismo mes'),
                calendarMonth: z.string().describe('Ese mes (AAAA-MM)'),
                retainedCustomers: z.int().describe('Cuántos del grupo compraron ese mes'),
                retentionRate: pct('Parte del grupo que compró ese mes'),
              }),
            )
            .describe('13 meses: el de la primera compra y los 12 siguientes'),
        }),
      )
      .describe('Las 12 cohortes más recientes, de la más nueva a la más antigua'),
  }),
  'Cohortes de clientes',
);

export const createCustomerReportRoutes = (actors: ActorResolver) => {
  /** First await of every handler: the tenant the actor opens reaches the queries (#26). */
  const owner = (req: Parameters<typeof fromNodeHeaders>[0]) =>
    actors.requireActor(fromNodeHeaders(req), { roles: ['OWNER'] });

  return [
    defineRoute({
      method: 'get',
      path: '/reports/customers/summary',
      operationId: 'getCustomerSummaryReport',
      tag: TAG,
      summary: `Resumen de clientes: cuántos hay, cuántos compraron o son nuevos y cuánto compraron. ${OWNER_ONLY}`,
      access: 'session',
      query: customerQuery,
      responses: { 200: { description: 'El reporte', schema: summary } },
    }).handle(async (req) => {
      const actor = await owner(req.headers);
      const query = readReportQuery(customerQuery, req.query);
      return { status: 200, body: await getCustomerSummaryReport(prisma, actor, reportRange(query)) };
    }),
    defineRoute({
      method: 'get',
      path: '/reports/customers/top',
      operationId: 'getTopCustomersReport',
      tag: TAG,
      summary: `Mejores clientes: cuánto y cada cuánto compra cada uno. ${OWNER_ONLY}`,
      access: 'session',
      query: customerQuery,
      responses: { 200: { description: 'El reporte', schema: topRows } },
    }).handle(async (req) => {
      const actor = await owner(req.headers);
      const query = readReportQuery(customerQuery, req.query);
      const rows = await getTopCustomersReport(prisma, actor, reportRange(query));
      const data = rows.map(({ lastPurchaseDate, ...row }) => ({ ...row, lastPurchaseDay: toBusinessDay(lastPurchaseDate) }));
      return { status: 200, body: { data } };
    }),
    defineRoute({
      method: 'get',
      path: '/reports/customers/segments',
      operationId: 'getCustomerSegmentsReport',
      tag: TAG,
      summary: `Clientes por nivel de gasto: VIP, Premium, Regular y Ocasional. ${OWNER_ONLY}`,
      access: 'session',
      query: customerQuery,
      responses: { 200: { description: 'El reporte', schema: segmentRows } },
    }).handle(async (req) => {
      const actor = await owner(req.headers);
      const query = readReportQuery(customerQuery, req.query);
      return { status: 200, body: { data: await getCustomerSegmentsReport(prisma, actor, reportRange(query)) } };
    }),
    defineRoute({
      method: 'get',
      path: '/reports/customers/retention',
      operationId: 'getCustomerRetentionReport',
      tag: TAG,
      summary: `Retención: clientes activos, inactivos, nuevos y recurrentes. ${OWNER_ONLY}`,
      access: 'session',
      query: customerQuery,
      responses: { 200: { description: 'El reporte', schema: retention } },
    }).handle(async (req) => {
      const actor = await owner(req.headers);
      const query = readReportQuery(customerQuery, req.query);
      return { status: 200, body: await getCustomerRetentionReport(prisma, actor, reportRange(query)) };
    }),
    defineRoute({
      method: 'get',
      path: '/reports/customers/activity',
      operationId: 'getCustomerActivityReport',
      tag: TAG,
      summary: `Clientes según hace cuánto compraron. ${OWNER_ONLY}`,
      access: 'session',
      query: customerQuery,
      responses: { 200: { description: 'El reporte', schema: activityRows } },
    }).handle(async (req) => {
      const actor = await owner(req.headers);
      const query = readReportQuery(customerQuery, req.query);
      const rows = await getCustomerActivityReport(prisma, actor, reportRange(query));
      const data = rows.map((row) => ({ ...row, daysSinceLastPurchase: row.daysSinceLastPurchase ?? null }));
      return { status: 200, body: { data } };
    }),
    defineRoute({
      method: 'get',
      path: '/reports/customers/cohorts',
      operationId: 'getCustomerCohortReport',
      tag: TAG,
      summary: `Cohortes: cuántos clientes vuelven cada mes, sobre toda la historia (si se envían \`from\` o \`to\`, se ignoran). ${OWNER_ONLY}`,
      access: 'session',
      query: cohortQuery,
      responses: { 200: { description: 'El reporte', schema: cohortRows } },
    }).handle(async (req) => {
      const actor = await owner(req.headers);
      const query = validate(cohortQuery, req.query);
      return { status: 200, body: { data: await getCustomerCohortReport(prisma, actor, query) } };
    }),
  ];
};
