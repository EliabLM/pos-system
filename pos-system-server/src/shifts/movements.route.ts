import { fromNodeHeaders } from 'better-auth/node';
import { z } from 'zod';
import type { ActorResolver } from '@pos/core/actor';
import { prisma } from '@pos/core/db';
import { runIdempotent } from '@pos/core/idempotency';
import {
  getCurrentShiftSummary,
  recordShiftMovement,
  type CashMovementWithCreator,
} from '@pos/core/shift-movements';
import { defineRoute } from '../contract/route.js';
import { component } from '../contract/schemas.js';
import { idempotencyKeyOf } from '../shared/infra/http/idempotency.js';
import { validate } from '../shared/infra/http/validate.js';

const movementType = z.enum(['WITHDRAWAL', 'DEPOSIT']).describe('`WITHDRAWAL` retiro, `DEPOSIT` ingreso');

const cashMovement = component(
  'CashMovement',
  z.object({
    id: z.string(),
    shiftId: z.string(),
    type: movementType,
    amount: z.number(),
    reason: z.string(),
    createdAt: z.string().describe('Fecha y hora del registro (ISO 8601)'),
    createdBy: z.object({ id: z.string(), name: z.string() }),
  }),
  'Retiro o ingreso de efectivo de un turno',
);

const movementRequest = component(
  'ShiftMovementRequest',
  z.strictObject({
    type: movementType,
    amount: z.number().positive('El monto debe ser mayor que cero').max(9_999_999_999.99),
    reason: z
      .string()
      .trim()
      .min(1, 'El motivo es obligatorio')
      .max(500, 'El motivo no puede superar 500 caracteres')
      .describe('Por qué entra o sale el efectivo'),
  }),
);

const shiftSummary = component(
  'ShiftSummary',
  z.object({
    shiftId: z.string(),
    deposits: z.number().describe('Total de ingresos'),
    withdrawals: z.number().describe('Total de retiros'),
    salesCount: z.int().describe('Ventas del turno, sin las anuladas'),
  }),
  'Cómo va un turno abierto. No trae el efectivo esperado: el conteo del cierre es ciego',
);

const currentShiftSummary = component(
  'CurrentShiftSummary',
  z.object({ summary: shiftSummary.nullable().describe('El del turno abierto de quien pregunta; `null` si no tiene') }),
);

const shiftParams = z.object({ id: z.uuid().describe('Turno abierto de quien pregunta') });

const toMovement = (found: CashMovementWithCreator): z.output<typeof cashMovement> => ({
  id: found.id,
  shiftId: found.shiftId,
  // A devolución is never recorded through here.
  type: found.type as z.output<typeof movementType>,
  amount: found.amount.toNumber(),
  reason: found.reason,
  createdAt: found.createdAt.toISOString(),
  createdBy: found.createdBy,
});

const TAG = 'Turnos';

/** Retiros e ingresos of the shift and how it is going (#306). There is no way to edit or delete a movement. */
export const createShiftMovementRoutes = (actors: ActorResolver) => [
  defineRoute({
    method: 'get',
    path: '/shifts/current/summary',
    operationId: 'getCurrentShiftSummary',
    tag: TAG,
    summary: 'Resumen del turno abierto de quien pregunta: ingresos, retiros y número de ventas',
    access: 'session',
    responses: { 200: { description: 'El resumen, o `null` sin turno abierto', schema: currentShiftSummary } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const found = await getCurrentShiftSummary(prisma, actor);
    return {
      status: 200,
      body: {
        summary: found && {
          ...found,
          deposits: found.deposits.toNumber(),
          withdrawals: found.withdrawals.toNumber(),
        },
      },
    };
  }),
  defineRoute({
    method: 'post',
    path: '/shifts/:id/movements',
    operationId: 'recordShiftMovement',
    tag: TAG,
    summary:
      'Registrar un retiro o un ingreso en el turno propio. No se edita ni se borra: un error se corrige con el movimiento contrario',
    access: 'session',
    params: shiftParams,
    body: movementRequest,
    idempotent: true,
    problems: [409],
    responses: { 201: { description: 'El movimiento registrado', schema: cashMovement } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const key = idempotencyKeyOf(req);
    const { id } = validate(shiftParams, req.params);
    const input = validate(movementRequest, req.body);
    return runIdempotent(
      prisma,
      actor,
      { key, operation: 'recordShiftMovement', payload: { shiftId: id, ...input } },
      async (tx) => ({ status: 201 as const, body: toMovement(await recordShiftMovement(tx, actor, id, input)) }),
    );
  }),
];
