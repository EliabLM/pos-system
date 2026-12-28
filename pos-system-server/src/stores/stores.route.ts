import { fromNodeHeaders } from 'better-auth/node';
import { z } from 'zod';
import type { ActorResolver } from '@pos/core/actor';
import { prisma } from '@pos/core/db';
import { createStore, deleteStore, getStore, updateStore } from '@pos/core/stores';
import { store } from '../catalogs/catalogs.route.js';
import { defineRoute } from '../contract/route.js';
import { component } from '../contract/schemas.js';
import { hasChanges, nameField, NO_CHANGES_MESSAGE, optionalField } from '../shared/infra/http/fields.js';
import { validate } from '../shared/infra/http/validate.js';

const storeDetail = component('StoreDetail', store);

const storeRemoved = component('StoreRemoved', z.object({ id: z.string() }));

const editableFields = {
  name: nameField,
  address: z.string().trim().min(1, 'La dirección es requerida').max(255, 'No puede superar 255 caracteres'),
  description: optionalField,
  city: optionalField,
  department: optionalField,
  phone: optionalField,
};

const createRequest = component(
  'CreateStoreRequest',
  z.strictObject({
    ...editableFields,
    saleNumberPrefix: z
      .string()
      .trim()
      .max(255)
      .optional()
      .describe('Prefijo de los números de venta; si no llega o llega en blanco, se arma a partir del nombre'),
    isActive: z.boolean().optional().describe('Activa si no se envía'),
  }),
);

const updateRequest = component(
  'UpdateStoreRequest',
  z
    .strictObject({ ...editableFields, isActive: z.boolean().describe('`false` la desactiva, `true` la reactiva') })
    .partial()
    .refine(hasChanges, NO_CHANGES_MESSAGE),
  'Lo que cambia de una tienda; lo que no se envía se queda como está',
);

const storeParams = z.object({ id: z.uuid().describe('Identificador de la tienda') });

type StoreRow = Awaited<ReturnType<typeof createStore>>;

const toStore = (row: StoreRow): z.output<typeof storeDetail> => ({
  id: row.id,
  name: row.name,
  address: row.address,
  description: row.description,
  city: row.city,
  department: row.department,
  phone: row.phone,
  saleNumberPrefix: row.saleNumberPrefix,
  isActive: row.isActive,
  lastSaleNumber: row.lastSaleNumber,
});

const TAG = 'Catálogo';
const OWNER = { roles: ['OWNER'] } as const;

export const createStoreRoutes = (actors: ActorResolver) => [
  defineRoute({
    method: 'get',
    path: '/stores/:id',
    operationId: 'getStore',
    tag: TAG,
    summary: 'Una tienda. El propietario lee cualquiera; el administrador, solo la suya',
    access: 'session',
    params: storeParams,
    responses: { 200: { description: 'La tienda', schema: storeDetail } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const { id } = validate(storeParams, req.params);
    return { status: 200, body: toStore(await getStore(prisma, actor, id)) };
  }),
  defineRoute({
    method: 'post',
    path: '/stores',
    operationId: 'createStore',
    tag: TAG,
    summary: 'Crear una tienda con su «Caja principal», en la misma operación. Solo el propietario',
    access: 'session',
    body: createRequest,
    problems: [409],
    responses: { 201: { description: 'La tienda creada', schema: storeDetail } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const input = validate(createRequest, req.body);
    return { status: 201, body: toStore(await createStore(prisma, actor, input)) };
  }),
  defineRoute({
    method: 'patch',
    path: '/stores/:id',
    operationId: 'updateStore',
    tag: TAG,
    summary: 'Editar, desactivar o reactivar una tienda. Solo el propietario',
    access: 'session',
    params: storeParams,
    body: updateRequest,
    problems: [409],
    responses: { 200: { description: 'La tienda como quedó', schema: storeDetail } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { id } = validate(storeParams, req.params);
    const changes = validate(updateRequest, req.body);
    return { status: 200, body: toStore(await updateStore(prisma, actor, id, changes)) };
  }),
  defineRoute({
    method: 'delete',
    path: '/stores/:id',
    operationId: 'deleteStore',
    tag: TAG,
    summary: 'Eliminar una tienda sin ventas ni saldos iniciales de clientes. Solo el propietario; 409 si tiene alguno',
    access: 'session',
    params: storeParams,
    problems: [409],
    responses: { 200: { description: 'La tienda eliminada', schema: storeRemoved } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { id } = validate(storeParams, req.params);
    await deleteStore(prisma, actor, id);
    return { status: 200, body: { id } };
  }),
];
