import { fromNodeHeaders } from 'better-auth/node';
import type { Request } from 'express';
import { z } from 'zod';
import type { ActorResolver } from '@pos/core/actor';
import { prisma, systemDb } from '@pos/core/db';
import { RuleError } from '@pos/core/errors';
import {
  EMAIL_ALREADY_CONFIRMED_MESSAGE,
  emailConfirmationLink,
  getEmailConfirmationStatus,
  rememberEmailConfirmation,
  requestEmailConfirmation,
  type EmailConfirmationStatus,
} from '@pos/core/email-confirmation';
import { releaseEmailSlot, takeEmailSlot } from '@pos/core/email-quota';
import { createWindowLimiter } from '@pos/core/rate-limit';
import { defineRoute } from '../contract/route.js';
import { component } from '../contract/schemas.js';
import { renderEmailConfirmationEmail } from '../notices/email-confirmation-email.js';
import type { EmailSender } from '../notices/email-sender.js';
import { DomainError, TooManyRequestsError } from '../shared/domain/errors.js';

export const EMAIL_CONFIRMATION_RESENDS_PER_HOUR = 3;
export const EMAILS_OFF_MESSAGE = 'Los correos de POS no están activos todavía';
export const RESEND_FAILED_MESSAGE = 'No pudimos enviar el correo. Intenta de nuevo en unos minutos';
export const EMAIL_LIMIT_MESSAGE = 'Hoy POS ya envió todos los correos que puede enviar. Intenta de nuevo mañana';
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
      .describe('Falta confirmar el correo: hay envío de correos, ya salió una confirmación, no se ha abierto el enlace y la dirección no está frenada'),
    stoppedBy: z
      .enum(['BOUNCE', 'COMPLAINT', 'SUPPRESSED'])
      .nullable()
      .describe(
        'POS dejó de escribir a este correo: `BOUNCE` si rebotó de forma permanente, `COMPLAINT` si se marcó un aviso como spam, `SUPPRESSED` si Resend no lo envió porque la dirección está en su lista de supresión. Se quita al pedir una confirmación nueva (POST) y, al confirmarla, vuelven los avisos',
      ),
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
  dailyLimit: number;
  resendsPerHour?: number;
}

export const createEmailConfirmationRoutes = (
  actors: ActorResolver,
  { sender, webUrl, dailyLimit, resendsPerHour = EMAIL_CONFIRMATION_RESENDS_PER_HOUR }: EmailConfirmationRouteOptions,
) => {
  const requireOwner = (req: Request) => actors.requireActor(fromNodeHeaders(req.headers), OWNER);
  const resends = createWindowLimiter(resendsPerHour, 60 * 60 * 1000);
  const view = (status: EmailConfirmationStatus) => {
    const available = sender !== null;
    return { ...status, available, needsConfirmation: available && status.sent && !status.verified && status.stoppedBy === null };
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
      summary: `Reenviar a mi correo el enlace para confirmarlo, que dura 7 días; solo sirve el último. Es también «Intentar otra vez» de un correo frenado por un rebote o una queja: si el enlace sale, la dirección deja de estar frenada y queda sin confirmar hasta que lo abra. Solo el propietario. ${resendsPerHour} por hora; después 429 con Retry-After. 409 si ya está confirmado y no está frenado y 503 si POS no envía correos o ya envió los del día (tope de 80, se intenta al día siguiente). Sin Idempotency-Key: repetirlo envía otro enlace`,
      access: 'session',
      problems: [409, 429, 503],
      responses: { 200: { description: 'El enlace salió', schema: emailConfirmation } },
    }).handle(async (req) => {
      const actor = await requireOwner(req);
      if (!sender) throw new UnavailableError(EMAILS_OFF_MESSAGE);
      const status = await getEmailConfirmationStatus(actor);
      if (status.verified && status.stoppedBy === null) throw new RuleError('CONFLICT', EMAIL_ALREADY_CONFIRMED_MESSAGE);
      const over = resends.hit(actor.userId);
      if (over) throw new TooManyRequestsError(TOO_MANY_MESSAGE, over.retryAfterSeconds);
      const slot = await takeEmailSlot(systemDb, new Date(), dailyLimit);
      if (!slot.taken) {
        if (slot.first) {
          req.log?.error(
            { event: 'email_daily_limit_reached', day: slot.day, limit: dailyLimit, sent: slot.sent },
            'Tope diario de correos de POS alcanzado: no salen más hoy',
          );
        }
        throw new UnavailableError(EMAIL_LIMIT_MESSAGE);
      }
      let sent: Awaited<ReturnType<typeof requestEmailConfirmation>>;
      try {
        sent = await requestEmailConfirmation(actor);
        const organization = await prisma.organization.findUniqueOrThrow({
          where: { id: actor.organizationId },
          select: { name: true },
        });
        const message = renderEmailConfirmationEmail({ organizationName: organization.name, link: emailConfirmationLink(webUrl, sent.token) });
        try {
          await sender.send({ to: sent.email, ...message, idempotencyKey: `email-confirmation/${sent.nonce}` });
        } catch (error) {
          req.log?.warn({ organizationId: actor.organizationId, error: error instanceof Error ? error.name : 'unknown' }, 'confirmación del correo no enviada');
          throw new UnavailableError(RESEND_FAILED_MESSAGE);
        }
      } catch (error) {
        await releaseEmailSlot(systemDb, slot.day);
        throw error;
      }
      const { email, nonce, issuedAt, reopen } = sent;
      await rememberEmailConfirmation(actor.userId, nonce, issuedAt, { reopen });
      return { status: 200, body: view({ email, verified: false, sent: true, stoppedBy: null }) };
    }),
  ];
};
