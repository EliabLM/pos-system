import { fromNodeHeaders } from 'better-auth/node';
import { z } from 'zod';
import type { ActorResolver } from '@pos/core/actor';
import { getAccountsReceivable } from '@pos/core/accounts-receivable';
import { prisma } from '@pos/core/db';
import { defineRoute } from '../contract/route.js';
import { component } from '../contract/schemas.js';
import { validate } from '../shared/infra/http/validate.js';

const receivableQuery = z.object({
  storeId: z
    .uuid()
    .optional()
    .describe('Solo lo de esa tienda (propietario). Al administrador se le ignora: siempre recibe lo de su tienda'),
  search: z
    .string()
    .trim()
    .max(100)
    .optional()
    .describe('Busca el cliente por nombre, documento o teléfono, sin distinguir mayúsculas ni tildes; los números se comparan sin espacios ni signos. Solo filtra las filas: el resumen no cambia'),
});

const summarySchema = component(
  'AccountsReceivableSummary',
  z.object({
    total: z.number().describe('Suma de los saldos por cobrar de las ventas a crédito, también de clientes desactivados y de ventas sin cliente'),
    overdue: z
      .number()
      .describe('Lo vencido: el saldo de las ventas cuyo vencimiento ya pasó en Colombia. Es el mismo total de Ventas filtrada por Vencida'),
    customers: z.int().describe('Cuántas filas tienen saldo, contando «Sin cliente»'),
    overdueCustomers: z.int().describe('Cuántas filas tienen algo vencido, contando «Sin cliente»'),
    withoutCustomer: z
      .object({ balance: z.number(), overdue: z.number() })
      .nullable()
      .describe('Lo que suman las ventas viejas sin cliente, ya incluido en `total` y `overdue`; `null` si no hay'),
    upcoming: z.object({
      amount: z.number().describe('Saldo de las ventas que vencen entre `from` y `to`, sin lo vencido'),
      count: z.int().describe('Cuántas ventas suman ese monto'),
      from: z.iso.date().describe('Hoy en Colombia (AAAA-MM-DD)'),
      to: z.iso.date().describe('Siete días después de hoy, incluido'),
    }),
  }),
  'Lo que los clientes le deben al negocio, en la tienda que se ve',
);

const customerRow = component(
  'CustomerReceivable',
  z.object({
    customer: z
      .object({
        id: z.string(),
        firstName: z.string(),
        lastName: z.string(),
        document: z.string().nullable(),
        documentType: z.string().nullable(),
        phone: z.string().nullable(),
        isActive: z.boolean().describe('Un cliente desactivado sigue saliendo mientras deba'),
      })
      .nullable()
      .describe('`null` en la fila «Sin cliente»: las ventas viejas a crédito que no tienen uno, juntas'),
    balance: z.number().describe('Suma de los saldos por cobrar de sus ventas'),
    overdue: z.number().describe('Lo que tiene vencido'),
    salesCount: z.int().describe('Cuántas ventas con saldo suma'),
    oldestDueDate: z.iso.date().nullable().describe('El vencimiento más viejo de esas ventas (AAAA-MM-DD, Colombia); `null` si ninguna tiene'),
  }),
  'Un cliente con saldo por cobrar',
);

const receivableSchema = component(
  'AccountsReceivable',
  z.object({
    store: z
      .object({ id: z.string(), name: z.string() })
      .nullable()
      .describe('La tienda que se ve: la pedida por el propietario o la del administrador; `null` si son todas'),
    summary: summarySchema,
    customers: z
      .array(customerRow)
      .describe('Una fila por cliente: primero lo vencido, del vencimiento más viejo al más nuevo; después lo demás por vencimiento'),
  }),
  'Cuentas por cobrar: el resumen y quién debe',
);

export const createAccountsReceivableRoutes = (actors: ActorResolver) => [
  defineRoute({
    method: 'get',
    path: '/accounts-receivable',
    operationId: 'getAccountsReceivable',
    tag: 'Cuentas por cobrar',
    summary:
      'Total por cobrar, lo vencido, lo de los próximos 7 días y una fila por cliente con saldo. El propietario ve todas las tiendas o una; el administrador, solo la suya. 404 si la tienda pedida no es del negocio',
    access: 'session',
    query: receivableQuery,
    responses: { 200: { description: 'Las cuentas por cobrar', schema: receivableSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const filters = validate(receivableQuery, req.query);
    return { status: 200, body: await getAccountsReceivable(prisma, actor, filters) };
  }),
];
