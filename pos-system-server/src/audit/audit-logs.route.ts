import { fromNodeHeaders } from 'better-auth/node';
import { z } from 'zod';
import type { ActorResolver } from '@pos/core/actor';
import {
  AUDIT_EVENTS,
  AUDIT_THEMES,
  getAuditLog,
  listAuditLogs,
  type AuditEntryDetail,
  type AuditEntryView,
} from '@pos/core/audit-queries';
import { prisma } from '@pos/core/db';
import { RuleError } from '@pos/core/errors';
import { defineRoute } from '../contract/route.js';
import { component, pageOf, pageQuerySchema } from '../contract/schemas.js';
import { validate } from '../shared/infra/http/validate.js';

const entryShape = {
    id: z.string(),
    createdAt: z.string().describe('Fecha y hora (ISO 8601)'),
    event: z.string().nullable().describe('Identificador de la acción, como `sale.cancelled`'),
    eventLabel: z.string().nullable().describe('La acción en español, como «Venta anulada»; «Hizo un cambio» si el código no se conoce'),
    theme: z
      .enum(AUDIT_THEMES)
      .nullable()
      .describe('Sobre qué: `SALES`, `CASH`, `INVENTORY`, `PURCHASES`, `EXPENSES`, `CATALOG`, `USERS` o `BUSINESS`. `null` si el código no se conoce'),
    themeLabel: z.string().nullable().describe('El tema en español, como «Ventas» o «Catálogo»'),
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
};

const auditLog = component('AuditLogEntry', z.object(entryShape), 'Una acción registrada en la Bitácora');

const auditChange = z.object({
  field: z.string().describe('El campo guardado, como `salePrice`'),
  label: z.string().describe('El campo en español, como «Precio de venta»'),
  before: z.string().nullable().describe('Cómo estaba, ya legible; `null` si el registro no lo tenía (un alta)'),
  after: z.string().nullable().describe('Cómo quedó, ya legible; `null` si ya no lo tiene (un borrado)'),
});

const auditLogDetail = component(
  'AuditLogDetail',
  z.object({
    ...entryShape,
    changes: z
      .array(auditChange)
      .describe('Cada campo que cambió con su antes y su después; de un alta o un borrado, todos sus datos. Los ids van como el nombre de hoy y un dato personal como «Dato personal»'),
    link: z
      .object({
        type: z.enum(['sale', 'product', 'purchase']),
        id: z.string(),
        label: z
          .string()
          .describe('El número de la venta o de la compra, el nombre del producto o, en un saldo inicial, el nombre del proveedor'),
        kind: z
          .literal('OPENING_BALANCE')
          .optional()
          .describe('Solo en un saldo inicial: `OPENING_BALANCE`; una compra no lo trae'),
      })
      .nullable()
      .describe('La venta, el producto o la compra afectada; `null` si el registro no tiene una o ya no existe'),
  }),
  'Un registro de la Bitácora con su antes y su después',
);

const businessDay = z.iso.date('Usa el formato AAAA-MM-DD');
const auditQuery = z.object({
  event: z.enum(AUDIT_EVENTS).optional().describe('Solo esta acción'),
  theme: z.enum(AUDIT_THEMES).optional().describe('Solo este tema (sobre qué), también en los registros anteriores a los temas'),
  userId: z.uuid().optional().describe('Solo lo que hizo esta persona'),
  channel: z.enum(['WEB', 'APP', 'ASSISTANT']).optional().describe('Solo lo hecho por este canal; `ASSISTANT` es lo que hizo un asistente'),
  from: businessDay.optional().describe('Desde este día, incluido (AAAA-MM-DD, hora de Colombia)'),
  to: businessDay.optional().describe('Hasta este día, incluido (AAAA-MM-DD, hora de Colombia)'),
});

const toEntry = (entry: AuditEntryView): z.output<typeof auditLog> => ({
  ...entry,
  createdAt: entry.createdAt.toISOString(),
});

const toDetail = (entry: AuditEntryDetail): z.output<typeof auditLogDetail> => ({
  ...entry,
  createdAt: entry.createdAt.toISOString(),
});

const auditParams = z.object({ id: z.uuid().describe('Identificador del registro') });

export const createAuditLogRoutes = (actors: ActorResolver) => [
  defineRoute({
    method: 'get',
    path: '/audit-logs',
    operationId: 'listAuditLogs',
    tag: 'Bitácora',
    summary:
      'La Bitácora: quién hizo qué sobre qué, de lo más reciente a lo más antiguo, en el orden en que se escribió. Filtros por acción, tema, persona, canal y días de Colombia, que funcionan juntos. Solo el propietario',
    access: 'session',
    paginated: true,
    query: auditQuery,
    responses: { 200: { description: 'Una página de la Bitácora', schema: pageOf('AuditLogPage', auditLog) } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), { roles: ['OWNER'] });
    const { cursor, limit, ...filters } = validate(pageQuerySchema.extend(auditQuery.shape), req.query);
    const page = await listAuditLogs(prisma, actor, filters, { cursor, limit });
    return { status: 200, body: { data: page.data.map(toEntry), pageInfo: { nextCursor: page.nextCursor } } };
  }),
  defineRoute({
    method: 'get',
    path: '/audit-logs/:id',
    operationId: 'getAuditLog',
    tag: 'Bitácora',
    summary:
      'El detalle de un registro de la Bitácora: el antes y el después de cada campo con los nombres de hoy, y el enlace a la venta, el producto o la compra afectada. 404 si no existe o es de otra organización. Solo el propietario',
    access: 'session',
    params: auditParams,
    responses: { 200: { description: 'El registro con su detalle', schema: auditLogDetail } },
    problems: [404],
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), { roles: ['OWNER'] });
    const { id } = validate(auditParams, req.params);
    const entry = await getAuditLog(prisma, actor, id);
    if (!entry) throw new RuleError('NOT_FOUND', 'No encontramos ese registro de la Bitácora');
    return { status: 200, body: toDetail(entry) };
  }),
];
