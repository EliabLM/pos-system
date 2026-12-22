import { fromNodeHeaders } from 'better-auth/node';
import { z } from 'zod';
import type { ActorResolver } from '@pos/core/actor';
import { prisma } from '@pos/core/db';
import { RuleError } from '@pos/core/errors';
import { runIdempotent } from '@pos/core/idempotency';
import type { Prisma } from '@pos/core/prisma/client';
import { addSalePayment, deleteSalePayment, updateSalePayment } from '@pos/core/sale-payments';
import { findSale, SALE_NOT_FOUND_MESSAGE } from '@pos/core/sale-queries';
import type { Actor } from '@pos/core/actor-error';
import { defineRoute } from '../contract/route.js';
import { component } from '../contract/schemas.js';
import { idempotencyKeyOf } from '../shared/infra/http/idempotency.js';
import { validate } from '../shared/infra/http/validate.js';
import { money, optionalText, saleSchema, toSale } from './sales.route.js';

const abonoAmount = money.positive('El monto del abono debe ser mayor que cero');

const abonoRequest = component(
  'SalePaymentRequest',
  z.strictObject({
    paymentMethodId: z.uuid().describe('Medio de pago activo; «Crédito» se rechaza'),
    amount: abonoAmount.describe('No puede superar el saldo por cobrar'),
    reference: optionalText(255),
    notes: optionalText(2000),
  }),
);

const abonoChange = component(
  'UpdateSalePaymentRequest',
  z
    .strictObject({
      amount: abonoAmount.optional().describe('No puede superar el saldo por cobrar'),
      reference: optionalText(255),
      notes: optionalText(2000),
      paymentDate: z.iso
        .datetime({ offset: true, message: 'Usa una fecha y hora ISO 8601' })
        .optional()
        .describe('Fecha en que se recibió el abono'),
    })
    .refine((change) => Object.values(change).some((value) => value !== undefined), 'Envía lo que quieres cambiar'),
  'Lo que cambia de un abono; lo que no se envía se queda como está',
);

const saleParams = z.object({ id: z.uuid().describe('Identificador de la venta') });

const paymentParams = saleParams.extend({ paymentId: z.uuid().describe('Identificador del abono') });

const TAG = 'Ventas';

async function saleAfter(tx: Prisma.TransactionClient, actor: Actor, saleId: string) {
  const sale = await findSale(tx, actor, saleId);
  if (!sale) throw new RuleError('NOT_FOUND', SALE_NOT_FOUND_MESSAGE);
  return toSale(sale);
}

export const createSalePaymentRoutes = (actors: ActorResolver) => [
  defineRoute({
    method: 'post',
    path: '/sales/:id/payments',
    operationId: 'addSalePayment',
    tag: TAG,
    summary:
      'Registrar un abono en el turno abierto propio. El administrador, solo en ventas de su tienda. 409 sin turno abierto o con el turno en cierre; 422 si supera el saldo por cobrar. Al completarlo, la venta queda pagada',
    access: 'session',
    params: saleParams,
    body: abonoRequest,
    idempotent: true,
    problems: [409],
    responses: { 201: { description: 'La venta con el abono', schema: saleSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const key = idempotencyKeyOf(req);
    const { id } = validate(saleParams, req.params);
    const input = validate(abonoRequest, req.body);
    return runIdempotent(
      prisma,
      actor,
      { key, operation: 'addSalePayment', payload: { saleId: id, ...input } },
      async (tx) => {
        await addSalePayment(tx, actor, id, input);
        return { status: 201 as const, body: await saleAfter(tx, actor, id) };
      },
    );
  }),
  defineRoute({
    method: 'patch',
    path: '/sales/:id/payments/:paymentId',
    operationId: 'updateSalePayment',
    tag: TAG,
    summary:
      'Corregir un abono mientras su turno siga abierto; el administrador, solo los de su propio turno (403). 409 con el turno en cierre o cerrado',
    access: 'session',
    params: paymentParams,
    body: abonoChange,
    idempotent: true,
    problems: [409],
    responses: { 200: { description: 'La venta con el abono corregido', schema: saleSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const key = idempotencyKeyOf(req);
    const { id, paymentId } = validate(paymentParams, req.params);
    const input = validate(abonoChange, req.body);
    return runIdempotent(
      prisma,
      actor,
      { key, operation: 'updateSalePayment', payload: { saleId: id, paymentId, ...input } },
      async (tx) => {
        await updateSalePayment(tx, actor, { saleId: id, paymentId }, {
          ...input,
          paymentDate: input.paymentDate === undefined ? undefined : new Date(input.paymentDate),
        });
        return { status: 200 as const, body: await saleAfter(tx, actor, id) };
      },
    );
  }),
  defineRoute({
    method: 'delete',
    path: '/sales/:id/payments/:paymentId',
    operationId: 'deleteSalePayment',
    tag: TAG,
    summary:
      'Borrar un abono mientras su turno siga abierto; el administrador, solo los de su propio turno (403). 409 con el turno en cierre o cerrado',
    access: 'session',
    params: paymentParams,
    idempotent: true,
    problems: [409],
    responses: { 200: { description: 'La venta sin el abono', schema: saleSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const key = idempotencyKeyOf(req);
    const { id, paymentId } = validate(paymentParams, req.params);
    return runIdempotent(
      prisma,
      actor,
      { key, operation: 'deleteSalePayment', payload: { saleId: id, paymentId } },
      async (tx) => {
        await deleteSalePayment(tx, actor, { saleId: id, paymentId });
        return { status: 200 as const, body: await saleAfter(tx, actor, id) };
      },
    );
  }),
];
