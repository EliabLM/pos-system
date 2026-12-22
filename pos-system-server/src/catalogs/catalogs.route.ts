import { fromNodeHeaders } from 'better-auth/node';
import { z } from 'zod';
import type { ActorResolver } from '@pos/core/actor';
import {
  listBrands,
  listCashRegisters,
  findOwnSeller,
  listCategories,
  listPaymentMethods,
  listSellers,
  listStores,
  listUnitMeasures,
} from '@pos/core/catalogs';
import { prisma } from '@pos/core/db';
import { defineRoute } from '../contract/route.js';
import { component, pageOf, pageQuerySchema } from '../contract/schemas.js';
import { validate } from '../shared/infra/http/validate.js';
import { brand, category, paymentMethod, seller, unitMeasure } from './catalogs.schemas.js';

export const store = component(
  'Store',
  z.object({
    id: z.string(),
    name: z.string(),
    address: z.string(),
    city: z.string().nullable(),
    department: z.string().nullable(),
    phone: z.string().nullable(),
    isActive: z.boolean(),
    description: z.string().nullable(),
    saleNumberPrefix: z.string().describe('Prefijo de los números de venta; no cambia después de crear la tienda'),
    lastSaleNumber: z.number().int().describe('Consecutivo de la última venta de la tienda'),
  }),
);

export const cashRegister = component(
  'CashRegister',
  z.object({
    id: z.string(),
    name: z.string(),
    storeId: z.string(),
    storeName: z.string(),
    isActive: z.boolean(),
  }),
);

const catalogQuery = z.object({
  search: z.string().trim().max(100).optional().describe('Busca en el nombre, sin distinguir mayúsculas'),
  status: z
    .enum(['active', 'inactive', 'all'])
    .default('active')
    .describe('Cuáles traer según su estado. El administrador siempre recibe solo los activos'),
});

const storeQuery = catalogQuery.extend({
  includeDeleted: z
    .enum(['true', 'false'])
    .optional()
    .describe('Con `true`, el propietario recibe también las tiendas eliminadas, para filtrar datos viejos. El administrador no las recibe'),
});

const cashRegisterQuery = catalogQuery.extend({
  status: z
    .enum(['active', 'inactive', 'all'])
    .default('active')
    .describe('Cuáles traer según su estado, también para el administrador dentro de su tienda'),
  storeId: z
    .uuid()
    .optional()
    .describe('Solo las cajas de esta tienda. El administrador siempre recibe las de su tienda'),
});

const TAG = 'Catálogo';

export const createCatalogRoutes = (actors: ActorResolver) => [
  defineRoute({
    method: 'get',
    path: '/payment-methods',
    operationId: 'listPaymentMethods',
    tag: TAG,
    summary: 'Medios de pago de la organización, por nombre',
    access: 'session',
    paginated: true,
    query: catalogQuery,
    responses: { 200: { description: 'Una página de medios de pago', schema: pageOf('PaymentMethodPage', paymentMethod) } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const { cursor, limit, ...filters } = validate(pageQuerySchema.extend(catalogQuery.shape), req.query);
    const page = await listPaymentMethods(prisma, actor, filters, { cursor, limit });
    return { status: 200, body: { data: page.data, pageInfo: { nextCursor: page.nextCursor } } };
  }),
  defineRoute({
    method: 'get',
    path: '/sellers/me',
    operationId: 'getOwnSeller',
    tag: TAG,
    summary: 'El vendedor propio de la persona de la sesión. 404 si no tiene uno activo',
    access: 'session',
    problems: [404],
    responses: { 200: { description: 'El vendedor propio', schema: seller } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    return { status: 200, body: await findOwnSeller(prisma, actor) };
  }),
  defineRoute({
    method: 'get',
    path: '/sellers',
    operationId: 'listSellers',
    tag: TAG,
    summary: 'Vendedores de la organización, por nombre',
    access: 'session',
    paginated: true,
    query: catalogQuery,
    responses: { 200: { description: 'Una página de vendedores', schema: pageOf('SellerPage', seller) } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const { cursor, limit, ...filters } = validate(pageQuerySchema.extend(catalogQuery.shape), req.query);
    const page = await listSellers(prisma, actor, filters, { cursor, limit });
    return { status: 200, body: { data: page.data, pageInfo: { nextCursor: page.nextCursor } } };
  }),
  defineRoute({
    method: 'get',
    path: '/stores',
    operationId: 'listStores',
    tag: TAG,
    summary: 'Tiendas por nombre: todas las de la organización para el propietario, solo la suya para el administrador',
    access: 'session',
    paginated: true,
    query: storeQuery,
    responses: { 200: { description: 'Una página de tiendas', schema: pageOf('StorePage', store) } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const { cursor, limit, includeDeleted, ...filters } = validate(
      pageQuerySchema.extend(storeQuery.shape),
      req.query,
    );
    const page = await listStores(prisma, actor, { ...filters, includeDeleted: includeDeleted === 'true' }, { cursor, limit });
    return { status: 200, body: { data: page.data, pageInfo: { nextCursor: page.nextCursor } } };
  }),
  defineRoute({
    method: 'get',
    path: '/cash-registers',
    operationId: 'listCashRegisters',
    tag: TAG,
    summary: 'Cajas por nombre: todas las de la organización para el propietario, solo las de su tienda para el administrador',
    access: 'session',
    paginated: true,
    query: cashRegisterQuery,
    responses: { 200: { description: 'Una página de cajas', schema: pageOf('CashRegisterPage', cashRegister) } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const { cursor, limit, ...filters } = validate(pageQuerySchema.extend(cashRegisterQuery.shape), req.query);
    const page = await listCashRegisters(prisma, actor, filters, { cursor, limit });
    return { status: 200, body: { data: page.data, pageInfo: { nextCursor: page.nextCursor } } };
  }),
  defineRoute({
    method: 'get',
    path: '/categories',
    operationId: 'listCategories',
    tag: TAG,
    summary: 'Categorías de la organización, por nombre',
    access: 'session',
    paginated: true,
    query: catalogQuery,
    responses: { 200: { description: 'Una página de categorías', schema: pageOf('CategoryPage', category) } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const { cursor, limit, ...filters } = validate(pageQuerySchema.extend(catalogQuery.shape), req.query);
    const page = await listCategories(prisma, actor, filters, { cursor, limit });
    return { status: 200, body: { data: page.data, pageInfo: { nextCursor: page.nextCursor } } };
  }),
  defineRoute({
    method: 'get',
    path: '/brands',
    operationId: 'listBrands',
    tag: TAG,
    summary: 'Marcas de la organización, por nombre',
    access: 'session',
    paginated: true,
    query: catalogQuery,
    responses: { 200: { description: 'Una página de marcas', schema: pageOf('BrandPage', brand) } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const { cursor, limit, ...filters } = validate(pageQuerySchema.extend(catalogQuery.shape), req.query);
    const page = await listBrands(prisma, actor, filters, { cursor, limit });
    return { status: 200, body: { data: page.data, pageInfo: { nextCursor: page.nextCursor } } };
  }),
  defineRoute({
    method: 'get',
    path: '/unit-measures',
    operationId: 'listUnitMeasures',
    tag: TAG,
    summary: 'Unidades de medida de la organización, por nombre',
    access: 'session',
    paginated: true,
    query: catalogQuery,
    responses: { 200: { description: 'Una página de unidades de medida', schema: pageOf('UnitMeasurePage', unitMeasure) } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const { cursor, limit, ...filters } = validate(pageQuerySchema.extend(catalogQuery.shape), req.query);
    const page = await listUnitMeasures(prisma, actor, filters, { cursor, limit });
    return { status: 200, body: { data: page.data, pageInfo: { nextCursor: page.nextCursor } } };
  }),
];
