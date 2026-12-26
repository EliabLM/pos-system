import { z } from 'zod';
import { applyNoticeUnsubscribe, previewNoticeUnsubscribe } from '@pos/core/notice-unsubscribe';
import { defineRoute } from '../contract/route.js';
import { component } from '../contract/schemas.js';
import { NotFoundError } from '../shared/domain/errors.js';
import { validate } from '../shared/infra/http/validate.js';

export const NOTICE_UNSUBSCRIBE_INVALID_MESSAGE = 'Este enlace no sirve';

const TAG = 'Cuenta';

const tokenQuery = z.object({ token: z.string().optional().describe('El token firmado del enlace del correo') });
const tokenBody = component(
  'ApplyNoticeUnsubscribeRequest',
  z.object({ token: z.string().optional().describe('El token firmado del enlace del correo') }),
);

const target = component(
  'NoticeUnsubscribe',
  z.object({ organizationName: z.string().describe('El negocio al que pertenece el aviso del enlace') }),
);

const notFound = () => new NotFoundError(NOTICE_UNSUBSCRIBE_INVALID_MESSAGE);

export const createNoticeUnsubscribeRoutes = () => [
  defineRoute({
    method: 'get',
    path: '/notice-unsubscribe',
    operationId: 'previewNoticeUnsubscribe',
    tag: TAG,
    summary:
      'Ver de qué negocio es el aviso del enlace para dejar de recibir el correo, sin iniciar sesión: el token firmado es la credencial. No cambia nada. 404, sin decir de quién era, si el token está alterado o ya no sirve',
    access: 'public',
    query: tokenQuery,
    problems: [404],
    responses: { 200: { description: 'El negocio del aviso', schema: target } },
  }).handle(async (req) => {
    const { token } = validate(tokenQuery, req.query);
    const found = await previewNoticeUnsubscribe(token);
    if (!found) throw notFound();
    return { status: 200, body: found, headers: { 'cache-control': 'no-store' } };
  }),
  defineRoute({
    method: 'post',
    path: '/notice-unsubscribe',
    operationId: 'applyNoticeUnsubscribe',
    tag: TAG,
    summary:
      'Apagar el aviso de vencimientos de quien firma el token, solo en ese negocio, sin iniciar sesión. El token va en el cuerpo o en la dirección (baja con un clic del correo, RFC 8058: el cuerpo del formulario se ignora). Deja su registro en la Bitácora a nombre del propietario. Sin Idempotency-Key: repetirlo deja lo mismo. 404 si el token está alterado o ya no sirve',
    access: 'public',
    query: tokenQuery,
    body: tokenBody,
    bodyOptional: true,
    problems: [404],
    responses: { 200: { description: 'El aviso quedó apagado', schema: target } },
  }).handle(async (req) => {
    const fromQuery = validate(tokenQuery, req.query).token;
    const fromBody = tokenBody.safeParse(req.body ?? {});
    const found = await applyNoticeUnsubscribe(fromQuery ?? (fromBody.success ? fromBody.data.token : undefined));
    if (!found) throw notFound();
    return { status: 200, body: found, headers: { 'cache-control': 'no-store' } };
  }),
];
