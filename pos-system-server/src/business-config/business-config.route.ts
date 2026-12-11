import { fromNodeHeaders } from 'better-auth/node';
import { z } from 'zod';
import type { ActorResolver } from '@pos/core/actor';
import {
  BUSINESS_TYPES,
  createBusinessSetting,
  getBusinessConfig,
  updateBusinessSetting,
} from '@pos/core/business-config';
import { prisma } from '@pos/core/db';
import { defineRoute } from '../contract/route.js';
import { component } from '../contract/schemas.js';
import { validate } from '../shared/infra/http/validate.js';

const setting = component(
  'BusinessSetting',
  z.object({ key: z.string(), value: z.string(), type: z.string(), description: z.string().nullable() }),
);

const businessConfig = component(
  'BusinessConfig',
  z.object({
    businessType: z
      .enum(BUSINESS_TYPES)
      .nullable()
      .describe('Giro del negocio: `liquor_store` licorera, `shoe_store` zapatería. Se fija en el alta y no cambia'),
    settings: z
      .array(setting)
      .describe('Las claves de la configuración, por clave. Quien no es propietario solo recibe `business_type`'),
  }),
);

const keyField = z.string().trim().min(1, 'La clave es requerida').max(255, 'No puede superar 255 caracteres');
const valueField = z.string().trim().max(2000, 'No puede superar 2000 caracteres');

const createRequest = component(
  'CreateBusinessSettingRequest',
  z.strictObject({
    key: keyField.describe('`business_type` se rechaza'),
    value: valueField,
    type: z.string().trim().min(1).max(255).optional().describe('`STRING` si no se envía'),
    description: z.string().trim().max(255).nullish(),
  }),
);

const updateRequest = component('UpdateBusinessSettingRequest', z.strictObject({ value: valueField }));

const settingParams = z.object({ key: keyField.describe('Clave de la configuración; `business_type` se rechaza') });

const TAG = 'Configuración';
const OWNER = { roles: ['OWNER'] } as const;

/** Configuration of the business (#349): any member reads the giro; the rest is the owner's. */
export const createBusinessConfigRoutes = (actors: ActorResolver) => [
  defineRoute({
    method: 'get',
    path: '/business-config',
    operationId: 'getBusinessConfig',
    tag: TAG,
    summary: 'Giro y configuración del negocio. Cualquier miembro lee el giro; las demás claves, solo el propietario',
    access: 'session',
    responses: { 200: { description: 'La configuración', schema: businessConfig } },
  }).handle(async (req) => {
    // First await of the handler: the tenant the actor opens reaches the query below (#26).
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    return { status: 200, body: await getBusinessConfig(prisma, actor) };
  }),
  defineRoute({
    method: 'post',
    path: '/business-config/settings',
    operationId: 'createBusinessSetting',
    tag: TAG,
    summary: 'Añadir una clave a la configuración. Solo el propietario; el giro (`business_type`) responde 403',
    access: 'session',
    body: createRequest,
    problems: [409],
    responses: { 201: { description: 'La clave creada', schema: setting } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const input = validate(createRequest, req.body);
    return { status: 201, body: await createBusinessSetting(prisma, actor, input) };
  }),
  defineRoute({
    method: 'patch',
    path: '/business-config/settings/:key',
    operationId: 'updateBusinessSetting',
    tag: TAG,
    summary: 'Cambiar el valor de una clave. Solo el propietario; el giro (`business_type`) no se cambia (403)',
    access: 'session',
    params: settingParams,
    body: updateRequest,
    responses: { 200: { description: 'La clave como quedó', schema: setting } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { key } = validate(settingParams, req.params);
    const { value } = validate(updateRequest, req.body);
    return { status: 200, body: await updateBusinessSetting(prisma, actor, key, value) };
  }),
];
