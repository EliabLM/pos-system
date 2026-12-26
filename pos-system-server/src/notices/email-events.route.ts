import { z } from 'zod';
import { recordEmailStop } from '@pos/core/email-stops';
import { defineRoute } from '../contract/route.js';
import { component } from '../contract/schemas.js';
import { DomainError, UnavailableError } from '../shared/domain/errors.js';
import { eventTypeOf, isSignedByResend, stopsOf, usableWebhookSecret } from './resend-events.js';

export const EMAIL_EVENTS_PATH = '/email-events';
export const EMAIL_EVENTS_OFF_MESSAGE = 'Los avisos de rebote no están activos';
export const INVALID_SIGNATURE_MESSAGE = 'La firma del aviso no es válida';
const INVALID_BODY_MESSAGE = 'El aviso no es JSON';

class UnauthenticatedError extends DomainError {
  constructor(message: string) {
    super(message, 401);
  }
}

class UnreadableEventError extends DomainError {
  constructor(message: string) {
    super(message, 422);
  }
}

const emailEvent = component(
  'EmailEvent',
  z.object({
    type: z.string().describe('Tipo de evento de Resend: `email.bounced` o `email.complained` frenan la dirección; los demás se ignoran'),
    created_at: z.string().optional().describe('Cuándo ocurrió, ISO 8601'),
    data: z
      .object({
        to: z.array(z.string()).optional().describe('Las direcciones del correo'),
        tags: z.unknown().optional().describe('Etiquetas del correo: solo cuentan los de POS (`app: pos`)'),
        bounce: z.object({ type: z.string().optional() }).optional().describe('Solo un rebote `Permanent` frena la dirección'),
      })
      .optional(),
  }),
);

const text = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

export const createEmailEventRoutes = ({ secret: configured, clock = () => new Date() }: { secret: string | null; clock?: () => Date }) => {
  const secret = usableWebhookSecret(configured);
  return [
  defineRoute({
    method: 'post',
    path: EMAIL_EVENTS_PATH,
    operationId: 'receiveEmailEvent',
    tag: 'Cuenta',
    summary:
      'Recibir los avisos de Resend sobre los correos de POS, sin sesión: la credencial es la firma (svix-id, svix-timestamp y svix-signature, con 5 minutos de margen). Un rebote permanente, una queja por spam o un envío que Resend suprimió (`email.suppressed`) frenan los correos a esa dirección hasta que el propietario la confirme otra vez; un rebote temporal no. Los avisos de correos que no son de POS (la cuenta se comparte con Alfolí), de direcciones que no están en POS o repetidos responden 204 sin cambiar nada. 401 con la firma inválida, 422 si el cuerpo firmado no es JSON, 503 sin la clave de firma configurada o vacía. Sin Idempotency-Key',
    access: 'public',
    body: emailEvent,
    problems: [401, 422, 503],
    responses: { 204: { description: 'El aviso se recibió', empty: true } },
  }).handle(async (req) => {
    if (!secret) throw new UnavailableError(EMAIL_EVENTS_OFF_MESSAGE);
    const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const now = clock();
    const signed = isSignedByResend(
      secret,
      { id: text(req.headers['svix-id']), timestamp: text(req.headers['svix-timestamp']), signature: text(req.headers['svix-signature']), body },
      now,
    );
    if (!signed) throw new UnauthenticatedError(INVALID_SIGNATURE_MESSAGE);
    let event: unknown;
    try {
      event = JSON.parse(body.toString('utf8'));
    } catch {
      throw new UnreadableEventError(INVALID_BODY_MESSAGE);
    }
    const stops = stopsOf(event, now);
    let stopped = 0;
    for (const stop of stops) stopped += await recordEmailStop(stop);
    req.log?.info({ event: 'email_event', type: eventTypeOf(event), stopped }, 'aviso de Resend recibido');
    return { status: 204, body: undefined };
  }),
  ];
};
