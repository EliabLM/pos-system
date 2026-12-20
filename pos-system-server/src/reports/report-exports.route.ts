import { fromNodeHeaders } from 'better-auth/node';
import { z } from 'zod';
import type { ActorResolver } from '@pos/core/actor';
import { prisma } from '@pos/core/db';
import { runIdempotent } from '@pos/core/idempotency';
import { EXCEL_REPORT_CODES } from '@pos/core/report-export';
import { exportReport } from '@pos/core/report-exports';
import { defineRoute } from '../contract/route.js';
import { component } from '../contract/schemas.js';
import { idempotencyKeyOf } from '../shared/infra/http/idempotency.js';
import { validate } from '../shared/infra/http/validate.js';
import { businessDay } from './report-query.js';

const filters = z
  .strictObject({
    from: businessDay.optional().describe('Desde este día, incluido (AAAA-MM-DD, hora de Colombia)'),
    to: businessDay.optional().describe('Hasta este día, incluido (AAAA-MM-DD, hora de Colombia)'),
    storeId: z.uuid().optional().describe('Solo esta tienda'),
    period: z.enum(['day', 'week', 'month', 'year']).optional().describe('Agrupación; solo en `sales.detailed`'),
  })
  .describe(
    'Los filtros con que se armó el reporte. `from` y `to` en todos salvo `inventory.stock_status` e `inventory.valuation`, que son del stock de hoy y no los llevan',
  );

const exportRequest = component(
  'ReportExportRequest',
  z.strictObject({
    report: z.enum(EXCEL_REPORT_CODES).describe('El reporte que se exporta a Excel'),
    filters,
  }),
  'Exportación de un reporte a Excel',
);

const exportResponse = component(
  'ReportExport',
  z.object({
    report: z.enum(EXCEL_REPORT_CODES),
    filters,
    exportedAt: z.iso.datetime().describe('Cuándo quedó en la Bitácora'),
  }),
  'Exportación registrada: el cliente arma el archivo solo con esta respuesta',
);

export const createReportExportRoutes = (actors: ActorResolver) => [
  defineRoute({
    method: 'post',
    path: '/reports/exports',
    operationId: 'recordReportExport',
    tag: 'Reportes',
    summary:
      'Registrar en la Bitácora la exportación a Excel de un reporte, con sus filtros (`report.exported`). El archivo se arma y se entrega solo si esta escritura responde 201: si falla, no hay archivo. 404 con una tienda que no es de la organización; 422 con un reporte sin Excel o un rango que falta, sobra o está al revés. Solo el propietario; el administrador recibe 403',
    access: 'session',
    body: exportRequest,
    idempotent: true,
    problems: [404],
    responses: { 201: { description: 'La exportación quedó registrada', schema: exportResponse } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), { roles: ['OWNER'] });
    const key = idempotencyKeyOf(req);
    const input = validate(exportRequest, req.body);
    return runIdempotent(prisma, actor, { key, operation: 'recordReportExport', payload: input }, async (tx) => ({
      status: 201 as const,
      body: await exportReport(tx, actor, input, () => ({ ...input, exportedAt: new Date().toISOString() })),
    }));
  }),
];
