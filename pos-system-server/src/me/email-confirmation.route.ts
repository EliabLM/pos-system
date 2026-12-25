import { fromNodeHeaders } from 'better-auth/node';
import type { Request } from 'express';
import { z } from 'zod';
import type { ActorResolver } from '@pos/core/actor';
import { prisma } from '@pos/core/db';
import {
  emailConfirmationLink,
  getEmailConfirmationStatus,
  rememberEmailConfirmation,
  requestEmailConfirmation,
  type EmailConfirmationStatus,
} from '@pos/core/email-confirmation';
import { createWindowLimiter } from '@pos/core/rate-limit';
import { defineRoute } from '../contract/route.js';
import { component } from '../contract/schemas.js';
import { renderEmailConfirmationEmail } from '../notices/email-confirmation-email.js';
import type { EmailSender } from '../notices/email-sender.js';
import { DomainError, TooManyRequestsError } from '../shared/domain/errors.js';

export const EMAIL_CONFIRMATION_RESENDS_PER_HOUR = 3;
export const EMAILS_OFF_MESSAGE = 'Los correos de POS no están activos todavía';
export const RESEND_FAILED_MESSAGE = 'No pudimos enviar el correo. Intenta de nuevo en unos minutos';
const TOO_MANY_MESSAGE = 'Ya pediste varios enlaces. Busca el último en tu correo, también en spam, o pide otro más tarde';

const OWNER = { roles: ['OWNER'] } as const;
const TAG = 'Cuenta';

const emailConfirmation = component(
  'EmailConfirmation',
  z.object({
    email: z.string().describe('El correo de la cuenta, al que va la confirmación'),
    verified: z.boolean().describe('El correo está confirmado'),
    sent: z.boolean().describe('POS ya envió al menos una confirmación a este correo'),
    available: z.boolean().describe('POS puede enviar correos: sin llave de Resend es `false` y no se muestra nada'),
    needsConfirmation: z
      .boolean()
      .describe('Falta confirmar el correo: hay envío de correos, ya salió una confirmación y no se ha abierto el enlace'),
  }),
);

class UnavailableError extends DomainError {
  constructor(message: string) {
    super(message, 503);
  }
}

export interface EmailConfirmationRouteOptions {
  sender: EmailSender | null;
  webUrl: string;
  resendsPerHour?: number;
}

export const createEmailConfirmationRoutes = (
  actors: ActorResolver,
  { sender, webUrl, resendsPerHour = EMAIL_CONFIRMATION_RESENDS_PER_HOUR }: EmailConfirmationRouteOptions,
) => {
  const requireOwner = (req: Request) => actors.requireActor(fromNodeHeaders(req.headers), OWNER);
  const resends = createWindowLimiter(resendsPerHour, 60 * 60 * 1000);
  const view = (status: EmailConfirmationStatus) => {
    const available = sender !== null;
    return { ...status, available, needsConfirmation: available && status.sent && !status.verified };
  };

  return [
    defineRoute({
      method: 'get',
      path: '/me/email-confirmation',
      operationId: 'getEmailConfirmation',
      tag: TAG,
      summary:
        'Si falta confirmar mi correo para recibir el aviso de vencimientos, para que la web y la app lo recuerden. Solo el propietario',
      access: 'session',
      responses: { 200: { description: 'La confirmación del correo de quien llama', schema: emailConfirmation } },
    }).handle(async (req) => {
      const actor = await requireOwner(req);
      return { status: 200, body: view(await getEmailConfirmationStatus(actor)) };
    }),
    defineRoute({
      method: 'post',
      path: '/me/email-confirmation',
      operationId: 'resendEmailConfirmation',
      tag: TAG,
      summary: `Reenviar a mi correo el enlace para confirmarlo, que dura 7 días; solo sirve el último. Solo el propietario. ${resendsPerHour} por hora; después 429 con Retry-After. 409 si ya está confirmado y 503 si POS no envía correos. Sin Idempotency-Key: repetirlo envía otro enlace`,
      access: 'session',
      problems: [409, 429, 503],
      responses: { 200: { description: 'El enlace salió', schema: emailConfirmation } },
    }).handle(async (req) => {
      const actor = await requireOwner(req);
      if (!sender) throw new UnavailableError(EMAILS_OFF_MESSAGE);
      const status = await getEmailConfirmationStatus(actor);
      if (!status.verified) {
        const over = resends.hit(actor.userId);
        if (over) throw new TooManyRequestsError(TOO_MANY_MESSAGE, over.retryAfterSeconds);
      }
      const { email, token, nonce, issuedAt } = await requestEmailConfirmation(actor);
      const organization = await prisma.organization.findUniqueOrThrow({
        where: { id: actor.organizationId },
        select: { name: true },
      });
      const message = renderEmailConfirmationEmail({ organizationName: organization.name, link: emailConfirmationLink(webUrl, token) });
      try {
        await sender.send({ to: email, ...message, idempotencyKey: `email-confirmation/${nonce}` });
      } catch (error) {
        req.log?.warn({ organizationId: actor.organizationId, error: error instanceof Error ? error.name : 'unknown' }, 'confirmación del correo no enviada');
        throw new UnavailableError(RESEND_FAILED_MESSAGE);
      }
      await rememberEmailConfirmation(actor.userId, nonce, issuedAt);
      return { status: 200, body: view({ email, verified: false, sent: true }) };
    }),
  ];
};
