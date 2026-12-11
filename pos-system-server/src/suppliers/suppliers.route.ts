import { fromNodeHeaders } from 'better-auth/node';
import { z } from 'zod';
import type { ActorResolver } from '@pos/core/actor';
import { prisma } from '@pos/core/db';
import { createSupplier, listSuppliers, updateSupplier, type SupplierListItem } from '@pos/core/suppliers';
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
  }),
);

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
});

/** Only what the contract publishes: the core also returns the latest purchases, for the web. */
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
});

const TAG = 'Proveedores';
const OWNER = { roles: ['OWNER'] } as const;

/** Suppliers (#349): administration only. */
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
    // First await of the handler: the tenant the actor opens reaches the query below (#26).
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { cursor, limit, ...filters } = validate(pageQuerySchema.extend(supplierQuery.shape), req.query);
    const page = await listSuppliers(prisma, actor, filters, { cursor, limit });
    return { status: 200, body: { data: page.data, pageInfo: { nextCursor: page.nextCursor } } };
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
];
