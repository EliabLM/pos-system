import { fromNodeHeaders } from 'better-auth/node';
import { z } from 'zod';
import type { ActorResolver } from '@pos/core/actor';
import { getCustomerBalance, type CustomerBalance } from '@pos/core/customer-balance';
import { getCustomerDetail, listCustomers } from '@pos/core/customers';
import { prisma } from '@pos/core/db';
import { defineRoute } from '../contract/route.js';
import { component, pageOf, pageQuerySchema } from '../contract/schemas.js';
import { saleSummary, toSummary } from '../sales/sales.route.js';
import { NotFoundError } from '../shared/domain/errors.js';
import { validate } from '../shared/infra/http/validate.js';

const customer = component(
  'Customer',
  z.object({
    id: z.string(),
    firstName: z.string(),
    lastName: z.string(),
    email: z.string().nullable(),
    phone: z.string().nullable(),
    document: z.string().nullable().describe('Número del documento de identidad'),
    documentType: z.string().nullable().describe('Tipo del documento (CC, NIT…)'),
    isActive: z.boolean(),
  }),
);

const customerDetail = component(
  'CustomerDetail',
  customer.extend({
    address: z.string().nullable(),
    city: z.string().nullable(),
    department: z.string().nullable(),
  }),
);

const customerBalance = component(
  'CustomerBalance',
  z.object({
    balance: z.number().describe('Saldo por cobrar: la suma de los saldos de sus ventas a crédito'),
    sales: z.array(saleSummary).describe('Sus ventas a crédito con saldo, de la que vence primero a la última'),
    payments: z
      .array(
        z.object({
          id: z.string(),
          amount: z.number(),
          reference: z.string().nullable(),
          paymentDate: z.string().describe('ISO 8601'),
          paymentMethod: z.object({
            id: z.string(),
            name: z.string(),
            type: z.enum(['CASH', 'CARD', 'TRANSFER', 'CREDIT', 'CHECK', 'OTHER']),
          }),
          sale: z.object({ id: z.string(), saleNumber: z.string() }),
        }),
      )
      .describe('Los últimos 50 abonos a sus ventas a crédito (también a las ya saldadas), del más reciente al más antiguo'),
  }),
  'Lo que un cliente debe',
);

const toBalance = ({ balance, sales, payments }: CustomerBalance): z.output<typeof customerBalance> => ({
  balance: balance.toNumber(),
  sales: sales.map(toSummary),
  payments: payments.map((payment) => ({
    ...payment,
    amount: payment.amount.toNumber(),
    paymentDate: payment.paymentDate.toISOString(),
  })),
});

const customerParams = z.object({ id: z.uuid().describe('Identificador del cliente') });

const customerQuery = z.object({
  search: z
    .string()
    .trim()
    .max(100)
    .optional()
    .describe('Busca en nombre, apellido, documento, teléfono y correo, sin distinguir mayúsculas; cada palabra debe coincidir'),
  status: z
    .enum(['active', 'inactive', 'all'])
    .default('active')
    .describe('Qué clientes traer según su estado. El administrador siempre recibe solo los activos'),
});

const listQuery = pageQuerySchema.extend(customerQuery.shape);

export const createCustomerRoutes = (actors: ActorResolver) => [
  defineRoute({
    method: 'get',
    path: '/customers',
    operationId: 'listCustomers',
    tag: 'Clientes',
    summary: 'Clientes de la organización, por nombre',
    access: 'session',
    paginated: true,
    query: customerQuery,
    responses: { 200: { description: 'Una página de clientes', schema: pageOf('CustomerPage', customer) } },
  }).handle(async (req) => {
    // First await of the handler: the tenant the actor opens reaches the query below (#26).
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const { cursor, limit, ...filters } = validate(listQuery, req.query);
    const page = await listCustomers(prisma, actor, filters, { cursor, limit });
    return { status: 200, body: { data: page.data, pageInfo: { nextCursor: page.nextCursor } } };
  }),
  defineRoute({
    method: 'get',
    path: '/customers/:id',
    operationId: 'getCustomer',
    tag: 'Clientes',
    summary: 'Detalle de un cliente de la organización',
    access: 'session',
    params: customerParams,
    responses: { 200: { description: 'El cliente', schema: customerDetail } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const { id } = validate(customerParams, req.params);
    const found = await getCustomerDetail(prisma, actor, id);
    if (!found) throw new NotFoundError('No existe ese cliente');
    return { status: 200, body: found };
  }),
  defineRoute({
    method: 'get',
    path: '/customers/:id/balance',
    operationId: 'getCustomerBalance',
    tag: 'Clientes',
    summary:
      'Saldo por cobrar de un cliente, con sus ventas a crédito (las vencidas marcadas) y sus abonos: el propietario ve las de todas las tiendas; el administrador, las de la suya',
    access: 'session',
    params: customerParams,
    responses: { 200: { description: 'Lo que debe', schema: customerBalance } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const { id } = validate(customerParams, req.params);
    if (!(await getCustomerDetail(prisma, actor, id))) throw new NotFoundError('No existe ese cliente');
    return { status: 200, body: toBalance(await getCustomerBalance(prisma, actor, id)) };
  }),
];
