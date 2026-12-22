import { fromNodeHeaders } from 'better-auth/node';
import { z } from 'zod';
import type { ActorResolver } from '@pos/core/actor';
import { prisma } from '@pos/core/db';
import { getShiftReport, listShifts, type ShiftReport } from '@pos/core/shift-history';
import type { ShiftWithRelations } from '@pos/core/shifts';
import { defineRoute } from '../contract/route.js';
import { component, pageOf, pageQuerySchema } from '../contract/schemas.js';
import { validate } from '../shared/infra/http/validate.js';

const reference = z.object({ id: z.string(), name: z.string() });

const summaryFields = {
  id: z.string(),
  status: z
    .enum(['OPEN', 'CLOSING', 'CLOSED'])
    .describe('`OPEN` abierto, `CLOSING` en cierre (contado, falta cerrarlo), `CLOSED` cerrado'),
  openedAt: z.string().describe('Fecha y hora de apertura (ISO 8601)'),
  closedAt: z.string().nullable().describe('Fecha y hora del cierre; `null` si no se ha cerrado'),
  forced: z.boolean().describe('Cierre forzado: lo cerró el propietario'),
  cashRegister: reference,
  store: reference,
  openedBy: reference.describe('Responsable del turno'),
};

const historyItem = component(
  'ShiftHistoryItem',
  z.object({
    ...summaryFields,
    count: z
      .object({
        countedCash: z.number().describe('Efectivo contado: fijo desde que se registra'),
        expectedCash: z.number().describe('Efectivo que debería haber en la caja'),
        difference: z.number().describe('Descuadre: contado menos esperado'),
      })
      .nullable()
      .describe('El arqueo ya registrado de un turno en cierre, para cerrarlo sin volver a contar; `null` en los demás'),
  }),
  'Turno del historial',
);

const storedCount = ({ status, countedCash, expectedCash, difference }: ShiftWithRelations) =>
  status === 'CLOSING' && countedCash && expectedCash && difference
    ? {
        countedCash: countedCash.toNumber(),
        expectedCash: expectedCash.toNumber(),
        difference: difference.toNumber(),
      }
    : null;

const toShiftSummary = (found: ShiftWithRelations) => ({
  id: found.id,
  status: found.status,
  openedAt: found.openedAt.toISOString(),
  closedAt: found.closedAt?.toISOString() ?? null,
  forced: found.forced,
  cashRegister: { id: found.cashRegister.id, name: found.cashRegister.name },
  store: found.cashRegister.store,
  openedBy: found.openedBy,
});

const toHistoryItem = (found: ShiftWithRelations): z.output<typeof historyItem> => ({
  ...toShiftSummary(found),
  count: storedCount(found),
});

const closedShift = component(
  'ClosedShift',
  z.object({
    ...summaryFields,
    closedBy: reference.nullable().describe('Quién lo cerró: en un cierre forzado, el propietario'),
    base: z.number().describe('Efectivo contado al abrir'),
    lastCountedCash: z
      .number()
      .nullable()
      .describe('Lo contado en el cierre anterior de la caja; `null` si no tenía cierres'),
    baseDifference: z
      .number()
      .nullable()
      .describe('Diferencia de apertura: base menos el cierre anterior; `null` si la caja no tenía cierres'),
    expectedCash: z.number().describe('Base, más cobros en efectivo e ingresos, menos retiros y devoluciones'),
    countedCash: z.number().describe('Efectivo contado al cerrar'),
    difference: z.number().describe('Descuadre: contado menos esperado; positivo es sobrante y negativo faltante'),
    closingNote: z.string().nullable(),
  }),
  'Turno cerrado con su arqueo',
);

const shiftReport = component(
  'ShiftReport',
  z.object({
    shift: closedShift,
    salesCount: z.int().describe('Número de ventas del turno, contando las anuladas después del cierre'),
    paymentTotals: z
      .array(
        z.object({
          paymentMethodId: z.string(),
          name: z.string(),
          type: z
            .enum(['CASH', 'CARD', 'TRANSFER', 'CREDIT', 'CHECK', 'OTHER'])
            .describe('Solo `CASH` entra en el arqueo; los demás son informativos'),
          total: z.number(),
        }),
      )
      .describe('Cobros por medio de pago, por nombre'),
    cancelledSales: z
      .array(
        z.object({
          id: z.string(),
          saleNumber: z.string(),
          total: z.number(),
          cancelledAt: z.string().nullable(),
          afterClose: z.boolean().describe('Anulada después del cierre: el turno la sigue contando'),
        }),
      )
      .describe('Ventas anuladas del turno'),
    movements: z
      .array(
        z.object({
          id: z.string(),
          type: z
            .enum(['WITHDRAWAL', 'DEPOSIT', 'REFUND'])
            .describe('`WITHDRAWAL` retiro, `DEPOSIT` ingreso, `REFUND` devolución'),
          amount: z.number().describe('Siempre positivo; el tipo dice si entra o sale'),
          reason: z.string(),
          createdAt: z.string(),
          createdBy: reference,
        }),
      )
      .describe('Retiros, ingresos y devoluciones del turno, del más antiguo al más reciente'),
  }),
  'Reporte de cierre de un turno',
);

function arqueo(value: { toNumber(): number } | null): number {
  if (value === null) throw new Error('Turno cerrado sin arqueo');
  return value.toNumber();
}

const toReport = ({ shift, salesCount, paymentTotals, cancelledSales, movements }: ShiftReport) => ({
  shift: {
    ...toShiftSummary(shift),
    closedBy: shift.closedBy,
    base: shift.base.toNumber(),
    lastCountedCash: shift.proposedBase?.toNumber() ?? null,
    baseDifference: shift.baseDifference?.toNumber() ?? null,
    expectedCash: arqueo(shift.expectedCash),
    countedCash: arqueo(shift.countedCash),
    difference: arqueo(shift.difference),
    closingNote: shift.closingNote,
  },
  salesCount,
  paymentTotals: paymentTotals.map((payment) => ({ ...payment, total: payment.total.toNumber() })),
  cancelledSales: cancelledSales.map((sale) => ({
    ...sale,
    total: sale.total.toNumber(),
    cancelledAt: sale.cancelledAt?.toISOString() ?? null,
  })),
  movements: movements.map((movement) => ({
    id: movement.id,
    type: movement.type,
    amount: movement.amount.toNumber(),
    reason: movement.reason,
    createdAt: movement.createdAt.toISOString(),
    createdBy: movement.createdBy,
  })),
});

const historyQuery = z.object({
  date: z.iso.date().optional().describe('Solo los turnos abiertos ese día (AAAA-MM-DD, hora de Colombia)'),
  cashRegisterId: z.uuid().optional().describe('Solo los turnos de esta caja'),
});

const listQuery = pageQuerySchema.extend(historyQuery.shape);

const reportParams = z.object({ id: z.uuid().describe('Identificador del turno') });

const TAG = 'Turnos';

export const createShiftHistoryRoutes = (actors: ActorResolver) => [
  defineRoute({
    method: 'get',
    path: '/shifts',
    operationId: 'listShifts',
    tag: TAG,
    summary:
      'Historial de turnos, del más reciente al más antiguo: los suyos para el administrador, todos para el propietario',
    access: 'session',
    paginated: true,
    query: historyQuery,
    responses: { 200: { description: 'Una página de turnos', schema: pageOf('ShiftPage', historyItem) } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const { cursor, limit, ...filters } = validate(listQuery, req.query);
    const page = await listShifts(prisma, actor, filters, { cursor, limit });
    return { status: 200, body: { data: page.data.map(toHistoryItem), pageInfo: { nextCursor: page.nextCursor } } };
  }),
  defineRoute({
    method: 'get',
    path: '/shifts/:id/report',
    operationId: 'getShiftReport',
    tag: TAG,
    summary: 'Reporte de cierre de un turno cerrado',
    access: 'session',
    params: reportParams,
    problems: [409],
    responses: { 200: { description: 'El reporte', schema: shiftReport } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const { id } = validate(reportParams, req.params);
    return { status: 200, body: toReport(await getShiftReport(prisma, actor, id)) };
  }),
];
