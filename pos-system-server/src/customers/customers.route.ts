import { fromNodeHeaders } from 'better-auth/node';
import { z } from 'zod';
import type { ActorResolver } from '@pos/core/actor';
import { getCustomerBalance, type CustomerBalance } from '@pos/core/customer-balance';
import {
  createCustomer,
  deleteCustomer,
  getCustomerDetail,
  listCustomers,
  updateCustomer,
  type CustomerDetail,
} from '@pos/core/customers';
import {
  getCustomerStatistics,
  listCustomerPurchases,
  type CustomerPurchase,
} from '@pos/core/customer-purchases';
import { prisma } from '@pos/core/db';
import { runIdempotent } from '@pos/core/idempotency';
import { defineRoute } from '../contract/route.js';
import { component, pageOf, pageQuerySchema } from '../contract/schemas.js';
import { saleSummary, toSummary, toSummaryStatus } from '../sales/sales.route.js';
import { NotFoundError } from '../shared/domain/errors.js';
import { hasChanges, nameField, NO_CHANGES_MESSAGE, optionalField } from '../shared/infra/http/fields.js';
import { idempotencyKeyOf } from '../shared/infra/http/idempotency.js';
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
    createdAt: z.string().describe('ISO 8601'),
    updatedAt: z.string().describe('ISO 8601'),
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

const customerStatistics = component(
  'CustomerStatistics',
  z.object({
    totalPurchases: z.int().describe('Cuántas ventas tiene, sin las anuladas'),
    totalSpent: z.number().describe('Suma del total de esas ventas'),
    averagePurchase: z.number().describe('Promedio por venta'),
    lastPurchaseDate: z.string().nullable().describe('ISO 8601'),
    favoriteProducts: z
      .array(
        z.object({
          productId: z.string(),
          productName: z.string(),
          totalQuantity: z.int(),
          totalSpent: z.number(),
        }),
      )
      .describe('Los cinco productos que más unidades ha comprado'),
  }),
  'Lo que ha comprado un cliente',
);

const customerPurchase = component(
  'CustomerPurchase',
  z.object({
    id: z.string(),
    saleNumber: z.string(),
    status: saleSummary.shape.status,
    overdue: z.boolean().describe('A crédito y con el vencimiento pasado'),
    saleDate: z.string().describe('ISO 8601'),
    total: z.number(),
  }),
  'Una venta del historial de un cliente',
);

const toPurchase = (sale: CustomerPurchase): z.output<typeof customerPurchase> => ({
  id: sale.id,
  saleNumber: sale.saleNumber,
  status: toSummaryStatus(sale.status),
  overdue: sale.overdue,
  saleDate: sale.saleDate.toISOString(),
  total: sale.total.toNumber(),
});

const firstName = nameField;
const lastName = z
  .string()
  .trim()
  .min(1, 'El apellido es requerido')
  .max(255, 'No puede superar 255 caracteres');

const editableFields = {
  firstName,
  lastName,
  email: optionalField,
  phone: optionalField,
  address: optionalField,
  city: optionalField,
  department: optionalField,
  document: optionalField,
  documentType: optionalField,
};

const createRequest = component('CreateCustomerRequest', z.strictObject(editableFields), 'Un cliente nuevo queda activo');

const updateRequest = component(
  'UpdateCustomerRequest',
  z
    .strictObject({ ...editableFields, isActive: z.boolean().describe('`false` lo desactiva, `true` lo reactiva') })
    .partial()
    .refine(hasChanges, NO_CHANGES_MESSAGE),
  'Lo que cambia de un cliente; lo que no se envía se queda como está',
);

const customerRemoved = component('CustomerRemoved', z.object({ id: z.string() }));

const toCustomer = (row: CustomerDetail): z.output<typeof customerDetail> => ({
  id: row.id,
  firstName: row.firstName,
  lastName: row.lastName,
  email: row.email,
  phone: row.phone,
  document: row.document,
  documentType: row.documentType,
  isActive: row.isActive,
  address: row.address,
  city: row.city,
  department: row.department,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

const TAG = 'Clientes';
const OWNER = { roles: ['OWNER'] } as const;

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
  city: z.string().trim().max(255).optional().describe('Solo los de esa ciudad, con el nombre exacto'),
  department: z.string().trim().max(255).optional().describe('Solo los de ese departamento, con el nombre exacto'),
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
    responses: { 200: { description: 'Una página de clientes', schema: pageOf('CustomerPage', customerDetail) } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const { cursor, limit, ...filters } = validate(listQuery, req.query);
    const page = await listCustomers(prisma, actor, filters, { cursor, limit });
    return { status: 200, body: { data: page.data.map(toCustomer), pageInfo: { nextCursor: page.nextCursor } } };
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
    return { status: 200, body: toCustomer(found) };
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
  defineRoute({
    method: 'get',
    path: '/customers/:id/statistics',
    operationId: 'getCustomerStatistics',
    tag: TAG,
    summary: 'Estadísticas de compras de un cliente, como en la web. Solo el propietario',
    access: 'session',
    params: customerParams,
    responses: { 200: { description: 'Sus cifras', schema: customerStatistics } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { id } = validate(customerParams, req.params);
    const statistics = await getCustomerStatistics(prisma, actor, id);
    return {
      status: 200,
      body: { ...statistics, lastPurchaseDate: statistics.lastPurchaseDate?.toISOString() ?? null },
    };
  }),
  defineRoute({
    method: 'get',
    path: '/customers/:id/purchases',
    operationId: 'listCustomerPurchases',
    tag: TAG,
    summary: 'Historial de compras de un cliente, de la más reciente a la más antigua. Solo el propietario',
    access: 'session',
    paginated: true,
    params: customerParams,
    responses: {
      200: { description: 'Una página de ventas', schema: pageOf('CustomerPurchasePage', customerPurchase) },
    },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { id } = validate(customerParams, req.params);
    const { cursor, limit } = validate(pageQuerySchema, req.query);
    const page = await listCustomerPurchases(prisma, actor, id, { cursor, limit });
    return { status: 200, body: { data: page.data.map(toPurchase), pageInfo: { nextCursor: page.nextCursor } } };
  }),
  defineRoute({
    method: 'post',
    path: '/customers',
    operationId: 'createCustomer',
    tag: TAG,
    summary:
      'Crear un cliente, el propietario o el administrador (como en la web). Queda activo. 409 si otro cliente tiene ese documento o ese email',
    access: 'session',
    body: createRequest,
    idempotent: true,
    problems: [409],
    responses: { 201: { description: 'El cliente creado', schema: customerDetail } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const key = idempotencyKeyOf(req);
    const input = validate(createRequest, req.body);
    return runIdempotent(prisma, actor, { key, operation: 'createCustomer', payload: input }, async (tx) => ({
      status: 201 as const,
      body: toCustomer(await createCustomer(tx, actor, input)),
    }));
  }),
  defineRoute({
    method: 'patch',
    path: '/customers/:id',
    operationId: 'updateCustomer',
    tag: TAG,
    summary:
      'Editar, desactivar o reactivar un cliente. A un desactivado no se le vende. Sin Idempotency-Key: repetirlo deja lo mismo. Solo el propietario',
    access: 'session',
    params: customerParams,
    body: updateRequest,
    problems: [409],
    responses: { 200: { description: 'El cliente como quedó', schema: customerDetail } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { id } = validate(customerParams, req.params);
    const changes = validate(updateRequest, req.body);
    return { status: 200, body: toCustomer(await updateCustomer(prisma, actor, id, changes)) };
  }),
  defineRoute({
    method: 'delete',
    path: '/customers/:id',
    operationId: 'deleteCustomer',
    tag: TAG,
    summary: 'Eliminar un cliente sin ventas; con ventas responde 422 y se desactiva en su lugar. Solo el propietario',
    access: 'session',
    params: customerParams,
    responses: { 200: { description: 'El cliente eliminado', schema: customerRemoved } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { id } = validate(customerParams, req.params);
    await deleteCustomer(prisma, actor, id);
    return { status: 200, body: { id } };
  }),
];
