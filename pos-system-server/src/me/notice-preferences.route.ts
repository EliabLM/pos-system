import { fromNodeHeaders } from 'better-auth/node';
import { z } from 'zod';
import type { ActorResolver } from '@pos/core/actor';
import { prisma } from '@pos/core/db';
import { getNoticePreferences, setDueNoticeEnabled, type NoticePreferences } from '@pos/core/notice-preferences';
import { defineRoute } from '../contract/route.js';
import { component } from '../contract/schemas.js';
import { validate } from '../shared/infra/http/validate.js';

const OWNER = { roles: ['OWNER'] } as const;
const TAG = 'Cuenta';

const noticePreferences = component(
  'NoticePreferences',
  z.object({
    dueNoticeEnabled: z
      .boolean()
      .describe('El propietario quiere el aviso de vencimientos por correo en este negocio. Viene encendido'),
    email: z.string().describe('El correo de la cuenta, al que llega el aviso'),
    available: z
      .boolean()
      .describe('POS puede enviar correos: sin llave de Resend es `false` y la web y la app no muestran la sección'),
  }),
);

const updateRequest = component(
  'UpdateNoticePreferencesRequest',
  z.strictObject({ dueNoticeEnabled: z.boolean('Debe ser verdadero o falso') }),
);

export interface NoticePreferencesRouteOptions {
  available: boolean;
}

export const createNoticePreferencesRoutes = (actors: ActorResolver, { available }: NoticePreferencesRouteOptions) => {
  const view = (preferences: NoticePreferences) => ({ ...preferences, available });
  return [
    defineRoute({
      method: 'get',
      path: '/me/notice-preferences',
      operationId: 'getNoticePreferences',
      tag: TAG,
      summary: 'Si recibo por correo el aviso de vencimientos en este negocio, y a qué correo. Solo el propietario; el administrador recibe 403',
      access: 'session',
      responses: { 200: { description: 'Mis avisos en este negocio', schema: noticePreferences } },
    }).handle(async (req) => {
      const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
      return { status: 200, body: view(await getNoticePreferences(prisma, actor)) };
    }),
    defineRoute({
      method: 'patch',
      path: '/me/notice-preferences',
      operationId: 'updateNoticePreferences',
      tag: TAG,
      summary:
        'Encender o apagar mi aviso de vencimientos por correo. Solo cambia el mío, no el de otro propietario del negocio. Solo el propietario. Deja su registro en la Bitácora; guardar el mismo valor no deja nada. Sin Idempotency-Key: repetirlo deja lo mismo',
      access: 'session',
      body: updateRequest,
      responses: { 200: { description: 'Mis avisos como quedaron', schema: noticePreferences } },
    }).handle(async (req) => {
      const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
      const { dueNoticeEnabled } = validate(updateRequest, req.body);
      return { status: 200, body: view(await setDueNoticeEnabled(prisma, actor, dueNoticeEnabled)) };
    }),
  ];
};
