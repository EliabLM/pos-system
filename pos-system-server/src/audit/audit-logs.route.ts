import { fromNodeHeaders } from 'better-auth/node';
import { z } from 'zod';
import type { ActorResolver } from '@pos/core/actor';
import { AUDIT_EVENTS, listAuditLogs, type AuditEntryView } from '@pos/core/audit-queries';
import { prisma } from '@pos/core/db';
import { defineRoute } from '../contract/route.js';
import { component, pageOf, pageQuerySchema } from '../contract/schemas.js';
import { validate } from '../shared/infra/http/validate.js';

const auditLog = component(
  'AuditLogEntry',
  z.object({
    id: z.string(),
    createdAt: z.string().describe('Fecha y hora (ISO 8601)'),
    event: z.string().nullable().describe('Identificador de la acción, como `sale.cancelled`'),
    eventLabel: z.string().nullable().describe('La acción en español, como «Venta anulada»'),
    description: z.string().describe('Los datos clave en una línea; vacía cuando la acción lo dice todo'),
    user: z.object({ id: z.string(), name: z.string() }).nullable().describe('Quién lo hizo; `null` si ya no existe'),
    channel: z
      .enum(['WEB', 'APP', 'ASSISTANT'])
      .nullable()
      .describe('Desde dónde: `WEB`, `APP` o `ASSISTANT` (un asistente). `null` en lo registrado antes de guardar el canal'),
    assistant: z
      .object({
        name: z.string().describe('El nombre que el asistente se puso'),
        domain: z.string().nullable().describe('Dominio de su `client_id`: de dónde viene de verdad'),
      })
      .nullable()
      .describe('Solo con `channel` = `ASSISTANT`'),
  }),
  'Una acción registrada en la auditoría',
);

const businessDay = z.iso.date('Usa el formato AAAA-MM-DD');
const auditQuery = z.object({
  event: z.enum(AUDIT_EVENTS).optional().describe('Solo esta acción'),
  userId: z.uuid().optional().describe('Solo lo que hizo esta persona'),
  from: businessDay.optional().describe('Desde este día, incluido (AAAA-MM-DD, hora de Colombia)'),
  to: businessDay.optional().describe('Hasta este día, incluido (AAAA-MM-DD, hora de Colombia)'),
});

const toEntry = (entry: AuditEntryView): z.output<typeof auditLog> => ({
  ...entry,
  createdAt: entry.createdAt.toISOString(),
});

/** Auditoría (#358): supervising the organization is the owner's. */
export const createAuditLogRoutes = (actors: ActorResolver) => [
  defineRoute({
    method: 'get',
    path: '/audit-logs',
    operationId: 'listAuditLogs',
    tag: 'Auditoría',
    summary: 'Quién hizo qué en la organización, de lo más reciente a lo más antiguo. Solo el propietario',
    access: 'session',
    paginated: true,
    query: auditQuery,
    responses: { 200: { description: 'Una página de la auditoría', schema: pageOf('AuditLogPage', auditLog) } },
  }).handle(async (req) => {
    // First await of the handler: the tenant the actor opens reaches the query below (#26).
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), { roles: ['OWNER'] });
    const { cursor, limit, ...filters } = validate(pageQuerySchema.extend(auditQuery.shape), req.query);
    const page = await listAuditLogs(prisma, actor, filters, { cursor, limit });
    return { status: 200, body: { data: page.data.map(toEntry), pageInfo: { nextCursor: page.nextCursor } } };
  }),
];
