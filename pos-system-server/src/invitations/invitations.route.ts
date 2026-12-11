import { fromNodeHeaders } from 'better-auth/node';
import type { Request } from 'express';
import { z } from 'zod';
import type { ActorResolver } from '@pos/core/actor';
import { prisma } from '@pos/core/db';
import {
  cancelInvitation,
  createInvitation,
  findPendingInvitations,
  type Invitation,
  type InvitationAuth,
} from '@pos/core/invitations';
import { defineRoute } from '../contract/route.js';
import { component } from '../contract/schemas.js';
import { validate } from '../shared/infra/http/validate.js';

const invitation = component(
  'Invitation',
  z.object({
    id: z
      .string()
      .describe('Secreto del enlace de invitación, `/invitacion/{id}` en la web: compártelo solo con la persona invitada'),
    email: z.string(),
    role: z.literal('ADMIN').describe('Siempre administrador'),
    store: z
      .object({ id: z.string(), name: z.string() })
      .nullable()
      .describe('Tienda que operará; `null` en invitaciones antiguas'),
    expiresAt: z.string().describe('Hasta cuándo se puede aceptar (ISO 8601)'),
  }),
  'Invitación pendiente de un administrador',
);

const invitationList = component('InvitationList', z.object({ data: z.array(invitation) }));

const createRequest = component(
  'CreateInvitationRequest',
  z.strictObject({
    email: z.string().trim().toLowerCase().pipe(z.email('Email inválido').max(254)),
    storeId: z.uuid('Selecciona una tienda válida').describe('Tienda activa de la organización que operará'),
  }),
);

const invitationParams = z.object({ id: z.uuid().describe('Identificador de la invitación') });

const toInvitation = ({ id, email, store, expiresAt }: Invitation): z.output<typeof invitation> => ({
  id,
  email,
  role: 'ADMIN',
  store,
  expiresAt: expiresAt.toISOString(),
});

const TAG = 'Usuarios';
const OWNER = { roles: ['OWNER'] } as const;

/**
 * Invitations (#356): the owner adds administrators with Better Auth, as the web
 * does. Accepting goes through `/api/auth/organization/accept-invitation`.
 * Administration, without `Idempotency-Key` (ADR 0003): inviting again replaces
 * the pending invitation.
 */
export const createInvitationRoutes = (actors: ActorResolver, auth: InvitationAuth) => {
  const requireOwner = (req: Request) => actors.requireActor(fromNodeHeaders(req.headers), OWNER);
  /** Better Auth acts as the same session the actor came from. */
  const sessionOf = (req: Request) => ({ auth, headers: fromNodeHeaders(req.headers) });
  return [
    defineRoute({
      method: 'get',
      path: '/invitations',
      operationId: 'listInvitations',
      tag: TAG,
      summary: 'Invitaciones pendientes y vigentes de la organización, la más reciente primero. Solo el propietario',
      access: 'session',
      responses: { 200: { description: 'Las invitaciones pendientes', schema: invitationList } },
    }).handle(async (req) => {
      // First await of the handler: the tenant the actor opens reaches the query below (#26).
      const actor = await requireOwner(req);
      return { status: 200, body: { data: (await findPendingInvitations(prisma, actor)).map(toInvitation) } };
    }),
    defineRoute({
      method: 'post',
      path: '/invitations',
      operationId: 'createInvitation',
      tag: TAG,
      summary:
        'Invitar por correo a un administrador de una tienda; reinvitar cancela la invitación pendiente anterior. No envía correos: comparte el enlace. Solo el propietario',
      access: 'session',
      body: createRequest,
      problems: [409],
      responses: { 201: { description: 'La invitación creada', schema: invitation } },
    }).handle(async (req) => {
      // First await of the handler: the tenant the actor opens reaches the queries below (#26).
      const actor = await requireOwner(req);
      const input = validate(createRequest, req.body);
      return { status: 201, body: toInvitation(await createInvitation(prisma, actor, sessionOf(req), input)) };
    }),
    defineRoute({
      method: 'delete',
      path: '/invitations/:id',
      operationId: 'cancelInvitation',
      tag: TAG,
      summary: 'Cancelar una invitación pendiente: su enlace deja de servir. Solo el propietario',
      access: 'session',
      params: invitationParams,
      responses: { 204: { description: 'Invitación cancelada', empty: true } },
    }).handle(async (req) => {
      const actor = await requireOwner(req);
      const { id } = validate(invitationParams, req.params);
      await cancelInvitation(prisma, actor, sessionOf(req), id);
      return { status: 204, body: undefined };
    }),
  ];
};
