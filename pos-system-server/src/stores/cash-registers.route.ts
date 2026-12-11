import { fromNodeHeaders } from 'better-auth/node';
import { z } from 'zod';
import type { ActorResolver } from '@pos/core/actor';
import { createCashRegister, updateCashRegister } from '@pos/core/cash-registers';
import { prisma } from '@pos/core/db';
import { cashRegister } from '../catalogs/catalogs.route.js';
import { defineRoute } from '../contract/route.js';
import { component } from '../contract/schemas.js';
import { hasChanges, nameField, NO_CHANGES_MESSAGE } from '../shared/infra/http/fields.js';
import { validate } from '../shared/infra/http/validate.js';

const createRequest = component(
  'CreateCashRegisterRequest',
  z.strictObject({ storeId: z.uuid().describe('Tienda de la caja; después no cambia'), name: nameField }),
);

const updateRequest = component(
  'UpdateCashRegisterRequest',
  z
    .strictObject({ name: nameField, isActive: z.boolean().describe('`false` la desactiva, `true` la reactiva') })
    .partial()
    .refine(hasChanges, NO_CHANGES_MESSAGE),
  'Lo que cambia de una caja; lo que no se envía se queda como está',
);

const cashRegisterParams = z.object({ id: z.uuid().describe('Identificador de la caja') });

const toCashRegister = (
  row: Awaited<ReturnType<typeof updateCashRegister>>,
): z.output<typeof cashRegister> => ({
  id: row.id,
  name: row.name,
  storeId: row.storeId,
  storeName: row.store.name,
  isActive: row.isActive,
});

const TAG = 'Catálogo';
const OWNER = { roles: ['OWNER'] } as const;

/** Administration of the cajas (#349). There is no way to delete one: it is deactivated. */
export const createCashRegisterRoutes = (actors: ActorResolver) => [
  defineRoute({
    method: 'post',
    path: '/cash-registers',
    operationId: 'createCashRegister',
    tag: TAG,
    summary: 'Crear una caja en una tienda. Solo el propietario',
    access: 'session',
    body: createRequest,
    problems: [404, 409],
    responses: { 201: { description: 'La caja creada', schema: cashRegister } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const input = validate(createRequest, req.body);
    return { status: 201, body: toCashRegister(await createCashRegister(prisma, actor, input)) };
  }),
  defineRoute({
    method: 'patch',
    path: '/cash-registers/:id',
    operationId: 'updateCashRegister',
    tag: TAG,
    summary: 'Renombrar, desactivar o reactivar una caja; nunca se borra. Solo el propietario',
    access: 'session',
    params: cashRegisterParams,
    body: updateRequest,
    problems: [409],
    responses: { 200: { description: 'La caja como quedó', schema: cashRegister } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { id } = validate(cashRegisterParams, req.params);
    const changes = validate(updateRequest, req.body);
    return { status: 200, body: toCashRegister(await updateCashRegister(prisma, actor, id, changes)) };
  }),
];
