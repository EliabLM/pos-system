import { fromNodeHeaders } from 'better-auth/node';
import { z } from 'zod';
import type { ActorResolver } from '@pos/core/actor';
import {
  disconnectAssistantOnce,
  listOwnAssistantConnections,
  type OwnAssistantConnection,
} from '@pos/core/assistant-connections';
import { defineRoute } from '../contract/route.js';
import { component } from '../contract/schemas.js';
import { idempotencyKeyOf } from '../shared/infra/http/idempotency.js';
import { validate } from '../shared/infra/http/validate.js';

const assistantConnection = component(
  'AssistantConnection',
  z.object({
    id: z.string(),
    assistant: z.object({
      name: z.string().describe('El nombre que el asistente se da'),
      domain: z.string().describe('Dominio que lo identifica, como `claude.ai`'),
    }),
    organization: z.object({ id: z.string(), name: z.string() }),
    access: z.enum(['READ', 'OPERATE']).describe('`READ` Consultar (solo lee), `OPERATE` Operar (también registra)'),
    connectedAt: z.string().describe('Cuándo se conectó (ISO 8601)'),
    lastUsedAt: z.string().nullable().describe('Última petición del asistente (ISO 8601); `null` si no ha hecho ninguna'),
  }),
  'Conexión de asistente: el permiso que la persona le dio sobre una organización',
);

const assistantConnections = component('AssistantConnectionList', z.object({ data: z.array(assistantConnection) }));

const removedConnection = component('AssistantConnectionRemoved', z.object({ id: z.string() }));

const connectionParams = z.object({ id: z.uuid().describe('Conexión propia') });

const toConnection = (found: OwnAssistantConnection): z.output<typeof assistantConnection> => ({
  ...found,
  connectedAt: found.connectedAt.toISOString(),
  lastUsedAt: found.lastUsedAt?.toISOString() ?? null,
});

const TAG = 'Asistentes';

/** Asistentes conectados (#336): each person sees and disconnects only their own. */
export const createAssistantConnectionRoutes = (actors: ActorResolver) => [
  defineRoute({
    method: 'get',
    path: '/assistant-connections',
    operationId: 'listAssistantConnections',
    tag: TAG,
    summary: 'Mis asistentes conectados, de todas mis organizaciones; el más reciente primero',
    access: 'session',
    responses: { 200: { description: 'Las conexiones propias', schema: assistantConnections } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    return { status: 200, body: { data: (await listOwnAssistantConnections(actor)).map(toConnection) } };
  }),
  defineRoute({
    method: 'delete',
    path: '/assistant-connections/:id',
    operationId: 'disconnectAssistant',
    tag: TAG,
    summary: 'Desconectar un asistente: su siguiente petición falla y tiene que conectarse de nuevo',
    access: 'session',
    params: connectionParams,
    idempotent: true,
    problems: [404],
    responses: { 200: { description: 'La conexión quitada', schema: removedConnection } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const key = idempotencyKeyOf(req);
    const { id } = validate(connectionParams, req.params);
    return disconnectAssistantOnce(actor, { key, connectionId: id }, () => ({ status: 200 as const, body: { id } }));
  }),
];
