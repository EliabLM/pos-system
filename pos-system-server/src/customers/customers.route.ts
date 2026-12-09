import { fromNodeHeaders } from 'better-auth/node';
import { z } from 'zod';
import type { ActorResolver } from '@pos/core/actor';
import { getCustomerDetail, listCustomers } from '@pos/core/customers';
import { prisma } from '@pos/core/db';
import { defineRoute } from '../contract/route.js';
import { component, pageOf, pageQuerySchema } from '../contract/schemas.js';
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
    params: z.object({ id: z.uuid().describe('Identificador del cliente') }),
    responses: { 200: { description: 'El cliente', schema: customerDetail } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const { id } = validate(z.object({ id: z.uuid() }), req.params);
    const found = await getCustomerDetail(prisma, actor, id);
    if (!found) throw new NotFoundError('No existe ese cliente');
    return { status: 200, body: found };
  }),
];
