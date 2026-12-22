import { fromNodeHeaders } from 'better-auth/node';
import { z } from 'zod';
import type { ActorResolver } from '@pos/core/actor';
import { prisma } from '@pos/core/db';
import { runIdempotent } from '@pos/core/idempotency';
import {
  closeShift,
  countShift,
  forceCloseShift,
  listUnclosedShifts,
  type ClosedShift,
} from '@pos/core/shift-close';
import { getCurrentShiftContext } from '@pos/core/shift-movements';
import { getShiftOptions, openShift, type ShiftWithRelations } from '@pos/core/shifts';
import { defineRoute } from '../contract/route.js';
import { component } from '../contract/schemas.js';
import { idempotencyKeyOf } from '../shared/infra/http/idempotency.js';
import { validate } from '../shared/infra/http/validate.js';

const reference = z.object({ id: z.string(), name: z.string() });

const shiftCount = z.object({
  countedCash: z.number().describe('Efectivo contado: fijo desde que se registra'),
  expectedCash: z.number().describe('Efectivo que debería haber en la caja'),
  difference: z.number().describe('Descuadre: contado menos esperado'),
});

const shift = component(
  'Shift',
  z.object({
    id: z.string(),
    status: z
      .enum(['OPEN', 'CLOSING', 'CLOSED'])
      .describe('`OPEN` abierto, `CLOSING` en cierre (contado, falta cerrarlo), `CLOSED` cerrado'),
    openedAt: z.string().describe('Fecha y hora de apertura (ISO 8601)'),
    base: z.number().describe('Efectivo contado al abrir'),
    lastCountedCash: z
      .number()
      .nullable()
      .describe('Lo contado en el último cierre de la caja al abrir, solo como referencia; `null` si no tenía cierres'),
    baseDifference: z
      .number()
      .nullable()
      .describe('Diferencia de apertura: base menos el último cierre; `null` si la caja no tenía cierres'),
    cashRegister: reference,
    store: reference,
    openedBy: reference.describe('Responsable del turno'),
    count: shiftCount
      .nullable()
      .describe('El arqueo; `null` mientras el turno está abierto: el esperado no se ve antes de contar'),
  }),
  'Turno de una caja',
);

const shiftCloseResult = component(
  'ShiftCloseResult',
  shift.extend({
    cancelledPendingSales: z
      .number()
      .int()
      .describe('Ventas pendientes de aprobación del turno que el cierre canceló («Turno cerrado sin aprobación»)'),
  }),
  'Turno recién cerrado',
);

const currentMovement = z.object({
  id: z.string(),
  type: z
    .enum(['WITHDRAWAL', 'DEPOSIT', 'REFUND'])
    .describe('`WITHDRAWAL` retiro, `DEPOSIT` ingreso, `REFUND` devolución'),
  amount: z.number().describe('Siempre positivo; el tipo dice si entra o sale'),
  reason: z.string(),
  createdAt: z.string().describe('Fecha y hora del registro (ISO 8601)'),
  createdBy: reference,
});

const currentShift = component(
  'CurrentShift',
  z.object({
    shift: shift.nullable().describe('El turno abierto o en cierre de quien pregunta; `null` si no tiene'),
    lastSellerId: z
      .string()
      .nullable()
      .describe('Vendedor de la última venta del turno, para proponerlo en la siguiente; `null` sin ventas'),
    movements: z
      .array(currentMovement)
      .describe('Retiros, ingresos y devoluciones del turno, del más antiguo al más reciente; vacío sin turno'),
  }),
);

const unclosedShiftList = component(
  'UnclosedShiftList',
  z.object({ data: z.array(shift) }),
  'Turnos abiertos o en cierre de la organización',
);

const shiftOption = component(
  'ShiftOption',
  z.object({
    id: z.string(),
    name: z.string(),
    store: reference,
    lastCountedCash: z
      .number()
      .nullable()
      .describe('Lo contado en el último cierre de la caja: referencia para contar la base, nunca la base'),
    openShift: z
      .object({ id: z.string(), openedAt: z.string(), openedBy: reference })
      .nullable()
      .describe('El turno abierto o en cierre de la caja; `null` si está libre'),
  }),
  'Caja activa donde se puede abrir un turno, libre u ocupada',
);

const shiftOptionList = component('ShiftOptionList', z.object({ data: z.array(shiftOption) }));

const optionsQuery = z.object({
  storeId: z
    .uuid()
    .optional()
    .describe('Solo las cajas de esta tienda. El administrador siempre recibe las de su tienda'),
});

const openShiftRequest = component(
  'OpenShiftRequest',
  z.strictObject({
    cashRegisterId: z.uuid().describe('Caja libre donde abrir'),
    base: z.number().min(0).max(9_999_999_999.99).describe('Efectivo contado en la caja; no se propone'),
  }),
);

const shiftParams = z.object({ id: z.uuid().describe('Identificador del turno') });

const countedCash = z.number().min(0).max(9_999_999_999.99);
const closingNote = z.string().trim().max(2000).nullish().describe('Obligatoria si el descuadre no es cero');

const countShiftRequest = component(
  'CountShiftRequest',
  z.strictObject({ countedCash: countedCash.describe('Efectivo contado en la caja, sin ver el esperado') }),
);

const closeShiftRequest = component(
  'CloseShiftRequest',
  z.strictObject({ note: closingNote }),
  'Solo la nota: el conteo ya quedó registrado y no se acepta otro monto',
);

const forceCloseShiftRequest = component(
  'ForceCloseShiftRequest',
  z.strictObject({
    countedCash: countedCash
      .optional()
      .describe('Conteo del propietario: obligatorio si el turno está abierto, no se envía si está en cierre'),
    note: closingNote,
  }),
  'Cierre forzado: un turno abierto exige el conteo; uno en cierre usa el guardado',
);

const amount = (value: { toNumber(): number } | null) => (value === null ? null : value.toNumber());

const countOf = ({ status, countedCash, expectedCash, difference }: ShiftWithRelations) =>
  status === 'OPEN' || !countedCash || !expectedCash || !difference
    ? null
    : {
        countedCash: countedCash.toNumber(),
        expectedCash: expectedCash.toNumber(),
        difference: difference.toNumber(),
      };

const toShift = (found: ShiftWithRelations): z.output<typeof shift> => ({
  id: found.id,
  status: found.status,
  openedAt: found.openedAt.toISOString(),
  base: found.base.toNumber(),
  lastCountedCash: amount(found.proposedBase),
  baseDifference: amount(found.baseDifference),
  cashRegister: { id: found.cashRegister.id, name: found.cashRegister.name },
  store: found.cashRegister.store,
  openedBy: found.openedBy,
  count: countOf(found),
});

const toCloseResult = (found: ClosedShift): z.output<typeof shiftCloseResult> => ({
  ...toShift(found),
  cancelledPendingSales: found.cancelledPendingSales,
});

const TAG = 'Turnos';

export const createShiftRoutes = (actors: ActorResolver) => [
  defineRoute({
    method: 'get',
    path: '/shifts/current',
    operationId: 'getCurrentShift',
    tag: TAG,
    summary: 'El turno abierto o en cierre de quien pregunta',
    access: 'session',
    responses: { 200: { description: 'El turno sin cerrar, o `null`', schema: currentShift } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const found = await getCurrentShiftContext(prisma, actor);
    return {
      status: 200,
      body: {
        shift: found && toShift(found.shift),
        lastSellerId: found?.lastSellerId ?? null,
        movements: found
          ? found.movements.map((movement) => ({
              id: movement.id,
              type: movement.type,
              amount: movement.amount.toNumber(),
              reason: movement.reason,
              createdAt: movement.createdAt.toISOString(),
              createdBy: movement.createdBy,
            }))
          : [],
      },
    };
  }),
  defineRoute({
    method: 'get',
    path: '/shifts/unclosed',
    operationId: 'listUnclosedShifts',
    tag: TAG,
    summary: 'Turnos abiertos o en cierre de la organización, del más antiguo al más reciente: solo el propietario',
    access: 'session',
    responses: { 200: { description: 'Los turnos sin cerrar', schema: unclosedShiftList } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    return { status: 200, body: { data: (await listUnclosedShifts(prisma, actor)).map(toShift) } };
  }),
  defineRoute({
    method: 'get',
    path: '/shifts/options',
    operationId: 'listShiftOptions',
    tag: TAG,
    summary:
      'Cajas activas para abrir un turno, libres u ocupadas: las de su tienda para el administrador, todas para el propietario',
    access: 'session',
    query: optionsQuery,
    responses: { 200: { description: 'Las cajas, por tienda y nombre', schema: shiftOptionList } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const { storeId } = validate(optionsQuery, req.query);
    const options = await getShiftOptions(prisma, actor, { storeId });
    return {
      status: 200,
      body: {
        data: options.map((option) => ({
          ...option,
          lastCountedCash: amount(option.lastCountedCash),
          openShift: option.openShift && { ...option.openShift, openedAt: option.openShift.openedAt.toISOString() },
        })),
      },
    };
  }),
  defineRoute({
    method: 'post',
    path: '/shifts',
    operationId: 'openShift',
    tag: TAG,
    summary: 'Abrir un turno en una caja libre con la base contada',
    access: 'session',
    body: openShiftRequest,
    idempotent: true,
    problems: [404, 409],
    responses: { 201: { description: 'El turno abierto', schema: shift } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const key = idempotencyKeyOf(req);
    const input = validate(openShiftRequest, req.body);
    return runIdempotent(prisma, actor, { key, operation: 'openShift', payload: input }, async (tx) => ({
      status: 201 as const,
      body: toShift(await openShift(tx, actor, input)),
    }));
  }),
  defineRoute({
    method: 'post',
    path: '/shifts/:id/count',
    operationId: 'countShift',
    tag: TAG,
    summary: 'Primer paso del cierre: registrar el conteo, que queda fijo, y ver el esperado y el descuadre',
    access: 'session',
    params: shiftParams,
    body: countShiftRequest,
    idempotent: true,
    problems: [404, 409],
    responses: { 200: { description: 'El turno en cierre, con su arqueo', schema: shift } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const key = idempotencyKeyOf(req);
    const { id } = validate(shiftParams, req.params);
    const input = validate(countShiftRequest, req.body);
    return runIdempotent(prisma, actor, { key, operation: 'countShift', payload: { id, ...input } }, async (tx) => ({
      status: 200 as const,
      body: toShift(await countShift(tx, actor, id, input)),
    }));
  }),
  defineRoute({
    method: 'post',
    path: '/shifts/:id/close',
    operationId: 'closeShift',
    tag: TAG,
    summary:
      'Segundo paso del cierre: cerrar un turno en cierre con su nota; cancela sus ventas pendientes de aprobación',
    access: 'session',
    params: shiftParams,
    body: closeShiftRequest,
    idempotent: true,
    problems: [404, 409],
    responses: { 200: { description: 'El turno cerrado', schema: shiftCloseResult } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const key = idempotencyKeyOf(req);
    const { id } = validate(shiftParams, req.params);
    const input = validate(closeShiftRequest, req.body);
    return runIdempotent(prisma, actor, { key, operation: 'closeShift', payload: { id, ...input } }, async (tx) => ({
      status: 200 as const,
      body: toCloseResult(await closeShift(tx, actor, id, input)),
    }));
  }),
  defineRoute({
    method: 'post',
    path: '/shifts/:id/force-close',
    operationId: 'forceCloseShift',
    tag: TAG,
    summary:
      'Cierre forzado: el propietario cierra el turno de otra persona; cancela sus ventas pendientes de aprobación',
    access: 'session',
    params: shiftParams,
    body: forceCloseShiftRequest,
    idempotent: true,
    problems: [404, 409],
    responses: { 200: { description: 'El turno cerrado, marcado como forzado', schema: shiftCloseResult } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const key = idempotencyKeyOf(req);
    const { id } = validate(shiftParams, req.params);
    const input = validate(forceCloseShiftRequest, req.body);
    return runIdempotent(prisma, actor, { key, operation: 'forceCloseShift', payload: { id, ...input } }, async (tx) => ({
      status: 200 as const,
      body: toCloseResult(await forceCloseShift(tx, actor, id, input)),
    }));
  }),
];
