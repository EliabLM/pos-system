import { fromNodeHeaders } from 'better-auth/node';
import { z } from 'zod';
import type { ActorResolver } from '@pos/core/actor';
import { prisma } from '@pos/core/db';
import {
  getSupplierStatistics,
  listSupplierPurchases,
  type SupplierPurchase,
} from '@pos/core/supplier-purchases';
import {
  createSupplier,
  deleteSupplier,
  listSuppliers,
  updateSupplier,
  type SupplierListItem,
} from '@pos/core/suppliers';
import { defineRoute } from '../contract/route.js';
import { component, pageOf, pageQuerySchema } from '../contract/schemas.js';
import { hasChanges, nameField, NO_CHANGES_MESSAGE, optionalField } from '../shared/infra/http/fields.js';
import { validate } from '../shared/infra/http/validate.js';

const supplier = component(
  'Supplier',
  z.object({
    id: z.string(),
    name: z.string(),
    contactName: z.string().nullable(),
    email: z.string().nullable(),
    phone: z.string().nullable(),
    address: z.string().nullable(),
    city: z.string().nullable(),
    department: z.string().nullable(),
    taxId: z.string().nullable().describe('NIT o RUC'),
    isActive: z.boolean(),
    createdAt: z.string().describe('ISO 8601'),
    updatedAt: z.string().describe('ISO 8601'),
  }),
);

const supplierRemoved = component('SupplierRemoved', z.object({ id: z.string() }), 'El proveedor eliminado');

const editableFields = {
  name: nameField,
  contactName: optionalField,
  email: optionalField,
  phone: optionalField,
  address: optionalField,
  city: optionalField,
  department: optionalField,
  taxId: optionalField,
};

const createRequest = component(
  'CreateSupplierRequest',
  z.strictObject({ ...editableFields, isActive: z.boolean().optional().describe('Activo si no se envía') }),
);

const updateRequest = component(
  'UpdateSupplierRequest',
  z
    .strictObject({ ...editableFields, isActive: z.boolean().describe('`false` lo desactiva, `true` lo reactiva') })
    .partial()
    .refine(hasChanges, NO_CHANGES_MESSAGE),
  'Lo que cambia de un proveedor; lo que no se envía se queda como está',
);

const supplierParams = z.object({ id: z.uuid().describe('Identificador del proveedor') });

const supplierQuery = z.object({
  search: z
    .string()
    .trim()
    .max(100)
    .optional()
    .describe('Busca en nombre, contacto, correo, teléfono y NIT, sin distinguir mayúsculas'),
  status: z.enum(['active', 'inactive', 'all']).default('active').describe('Cuáles traer según su estado'),
  city: z.string().trim().max(255).optional().describe('Solo los de esa ciudad, con el nombre exacto'),
  department: z.string().trim().max(255).optional().describe('Solo los de ese departamento, con el nombre exacto'),
});

const toSupplier = (row: SupplierListItem): z.output<typeof supplier> => ({
  id: row.id,
  name: row.name,
  contactName: row.contactName,
  email: row.email,
  phone: row.phone,
  address: row.address,
  city: row.city,
  department: row.department,
  taxId: row.taxId,
  isActive: row.isActive,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

const supplierStatistics = component(
  'SupplierStatistics',
  z.object({
    totalPurchases: z.int().describe('Cuántas compras tiene, sin las canceladas'),
    totalSpent: z.number().describe('Suma del total de esas compras'),
    averagePurchase: z.number().describe('Promedio por compra'),
    lastPurchaseDate: z.string().nullable().describe('ISO 8601'),
  }),
  'Lo que se le ha comprado a un proveedor',
);

const supplierPurchase = component(
  'SupplierPurchase',
  z.object({
    id: z.string(),
    purchaseNumber: z.string(),
    status: z.enum(['PENDING', 'RECEIVED', 'CANCELLED']),
    purchaseDate: z.string().describe('ISO 8601'),
    total: z.number(),
  }),
  'Una compra del historial de un proveedor',
);

const toPurchase = (purchase: SupplierPurchase): z.output<typeof supplierPurchase> => ({
  id: purchase.id,
  purchaseNumber: purchase.purchaseNumber,
  status: purchase.status,
  purchaseDate: purchase.purchaseDate.toISOString(),
  total: purchase.total.toNumber(),
});

const TAG = 'Proveedores';
const OWNER = { roles: ['OWNER'] } as const;

export const createSupplierRoutes = (actors: ActorResolver) => [
  defineRoute({
    method: 'get',
    path: '/suppliers',
    operationId: 'listSuppliers',
    tag: TAG,
    summary: 'Proveedores de la organización, por nombre. Solo el propietario',
    access: 'session',
    paginated: true,
    query: supplierQuery,
    responses: { 200: { description: 'Una página de proveedores', schema: pageOf('SupplierPage', supplier) } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { cursor, limit, ...filters } = validate(pageQuerySchema.extend(supplierQuery.shape), req.query);
    const page = await listSuppliers(prisma, actor, filters, { cursor, limit });
    return { status: 200, body: { data: page.data.map(toSupplier), pageInfo: { nextCursor: page.nextCursor } } };
  }),
  defineRoute({
    method: 'post',
    path: '/suppliers',
    operationId: 'createSupplier',
    tag: TAG,
    summary: 'Crear un proveedor. Solo el propietario',
    access: 'session',
    body: createRequest,
    problems: [409],
    responses: { 201: { description: 'El proveedor creado', schema: supplier } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const input = validate(createRequest, req.body);
    return { status: 201, body: toSupplier(await createSupplier(prisma, actor, input)) };
  }),
  defineRoute({
    method: 'patch',
    path: '/suppliers/:id',
    operationId: 'updateSupplier',
    tag: TAG,
    summary: 'Editar, desactivar o reactivar un proveedor. Solo el propietario',
    access: 'session',
    params: supplierParams,
    body: updateRequest,
    problems: [409],
    responses: { 200: { description: 'El proveedor como quedó', schema: supplier } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { id } = validate(supplierParams, req.params);
    const changes = validate(updateRequest, req.body);
    return { status: 200, body: toSupplier(await updateSupplier(prisma, actor, id, changes)) };
  }),
  defineRoute({
    method: 'delete',
    path: '/suppliers/:id',
    operationId: 'deleteSupplier',
    tag: TAG,
    summary: 'Eliminar un proveedor. Solo el propietario; 422 si tiene compras',
    access: 'session',
    params: supplierParams,
    problems: [422],
    responses: { 200: { description: 'El proveedor eliminado', schema: supplierRemoved } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { id } = validate(supplierParams, req.params);
    await deleteSupplier(prisma, actor, id);
    return { status: 200, body: { id } };
  }),
  defineRoute({
    method: 'get',
    path: '/suppliers/:id/statistics',
    operationId: 'getSupplierStatistics',
    tag: TAG,
    summary: 'Estadísticas de compras a un proveedor, como en la web. Solo el propietario',
    access: 'session',
    params: supplierParams,
    responses: { 200: { description: 'Sus cifras', schema: supplierStatistics } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { id } = validate(supplierParams, req.params);
    const statistics = await getSupplierStatistics(prisma, actor, id);
    return {
      status: 200,
      body: { ...statistics, lastPurchaseDate: statistics.lastPurchaseDate?.toISOString() ?? null },
    };
  }),
  defineRoute({
    method: 'get',
    path: '/suppliers/:id/purchases',
    operationId: 'listSupplierPurchases',
    tag: TAG,
    summary: 'Historial de compras a un proveedor, de la más reciente a la más antigua. Solo el propietario',
    access: 'session',
    paginated: true,
    params: supplierParams,
    responses: {
      200: { description: 'Una página de compras', schema: pageOf('SupplierPurchasePage', supplierPurchase) },
    },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { id } = validate(supplierParams, req.params);
    const { cursor, limit } = validate(pageQuerySchema, req.query);
    const page = await listSupplierPurchases(prisma, actor, id, { cursor, limit });
    return { status: 200, body: { data: page.data.map(toPurchase), pageInfo: { nextCursor: page.nextCursor } } };
  }),
];
