import { fromNodeHeaders } from 'better-auth/node';
import { z } from 'zod';
import type { ActorResolver } from '@pos/core/actor';
import { businessDayKey, businessDayStart } from '@pos/core/business-day';
import { prisma } from '@pos/core/db';
import { RuleError } from '@pos/core/errors';
import { runIdempotent } from '@pos/core/idempotency';
import {
  approvePendingSale,
  countPendingSales,
  findPendingSale,
  listPendingSales,
  PENDING_SALE_NOT_FOUND_MESSAGE,
  rejectPendingSale,
  requestSaleApproval,
  withdrawPendingSale,
  type PendingSaleRecord,
} from '@pos/core/pending-sales';
import type { Prisma } from '@pos/core/prisma/client';
import type { Actor } from '@pos/core/actor-error';
import { defineRoute } from '../contract/route.js';
import { component, pageOf, pageQuerySchema, stockShortageSchema } from '../contract/schemas.js';
import { idempotencyKeyOf } from '../shared/infra/http/idempotency.js';
import { validate } from '../shared/infra/http/validate.js';
import { saleRequestFields } from './sales.route.js';

const pendingSaleRequest = component(
  'CreatePendingSaleRequest',
  saleRequestFields.omit({ saleDate: true }).extend({
    items: z
      .array(
        saleRequestFields.shape.items.element.extend({
          unitMeasureId: z.uuid().nullish().describe('Unidad de medida en que se vende la línea, si se quiere guardar'),
        }),
      )
      .min(1, 'La venta debe tener al menos un artículo')
      .max(500),
  }),
  'La misma venta que `POST /sales`, sin fecha: queda pendiente hasta que el propietario la apruebe',
);

const pendingStatus = z
  .enum(['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'])
  .describe('`PENDING` espera al propietario, `APPROVED` aprobada (`saleId` es la venta), `REJECTED` rechazada por el propietario, `CANCELLED` cancelada (`reason` dice por qué)');

const reference = z.object({ id: z.string(), name: z.string() });

const pendingSaleSchema = component(
  'PendingSale',
  z.object({
    id: z.string(),
    status: pendingStatus,
    saleStatus: z.enum(['PAID', 'CREDIT']).describe('Cómo quedará la venta al aprobarla: pagada o a crédito'),
    dueDate: z.string().nullable().describe('AAAA-MM-DD; solo a crédito'),
    notes: z.string().nullable(),
    total: z.number(),
    shiftId: z.string().describe('Turno de quien la pidió: al aprobarla, la venta se registra en él'),
    store: reference,
    seller: reference,
    customer: reference.nullable(),
    requestedBy: reference.describe('Quién la pidió'),
    requestedAt: z.string().describe('ISO 8601'),
    resolvedBy: reference.nullable().describe('Quién la aprobó, la rechazó o la canceló'),
    resolvedAt: z.string().nullable().describe('ISO 8601'),
    reason: z.string().nullable().describe('Motivo del rechazo o de la cancelación'),
    saleId: z.string().nullable().describe('La venta registrada al aprobarla'),
    items: z.array(
      z.object({
        id: z.string(),
        productId: z.string(),
        productName: z.string(),
        quantity: z.int(),
        unitPrice: z.number(),
        subtotal: z.number(),
      }),
    ),
    payments: z
      .array(
        z.object({
          id: z.string(),
          amount: z.number(),
          reference: z.string().nullable(),
          paymentMethod: z.object({
            id: z.string(),
            name: z.string(),
            type: z.enum(['CASH', 'CARD', 'TRANSFER', 'CREDIT', 'CHECK', 'OTHER']),
          }),
        }),
      )
      .describe('Pagos propuestos: no se cobran mientras espera'),
    shortages: z.array(stockShortageSchema).describe('Lo que falta ahora por producto; vacío si ya no está pendiente'),
  }),
  'Venta pendiente de aprobación',
);

type PendingSaleBody = z.output<typeof pendingSaleSchema>;

const pendingCount = component(
  'PendingSaleCount',
  z.object({ pending: z.int().describe('Ventas que esperan al propietario') }),
  'El contador de «Ventas por aprobar»',
);

const money = (amount: Prisma.Decimal) => amount.toNumber();

const toPendingSale = (sale: PendingSaleRecord): PendingSaleBody => ({
  id: sale.id,
  status: sale.status,
  saleStatus: sale.saleStatus === 'PAID' ? 'PAID' : 'CREDIT',
  dueDate: sale.dueDate && businessDayKey(sale.dueDate),
  notes: sale.notes,
  total: money(sale.total),
  shiftId: sale.shiftId,
  store: sale.store,
  seller: sale.seller,
  customer: sale.customer && {
    id: sale.customer.id,
    name: `${sale.customer.firstName} ${sale.customer.lastName}`.trim(),
  },
  requestedBy: sale.requestedBy,
  requestedAt: sale.createdAt.toISOString(),
  resolvedBy: sale.resolvedBy,
  resolvedAt: sale.resolvedAt?.toISOString() ?? null,
  reason: sale.reason,
  saleId: sale.saleId,
  items: sale.items.map((item) => ({
    id: item.id,
    productId: item.productId,
    productName: item.product.name,
    quantity: item.quantity,
    unitPrice: money(item.unitPrice),
    subtotal: money(item.subtotal),
  })),
  payments: sale.payments.map((payment) => ({
    id: payment.id,
    amount: money(payment.amount),
    reference: payment.reference,
    paymentMethod: payment.paymentMethod,
  })),
  shortages: sale.shortages,
});

const listFilters = z.object({ status: pendingStatus.optional().describe('Solo las de este estado') });
const listQuery = pageQuerySchema.extend(listFilters.shape);
const pendingParams = z.object({ id: z.uuid().describe('Identificador de la venta pendiente') });

async function readBack(db: Prisma.TransactionClient, actor: Actor, id: string) {
  const sale = await findPendingSale(db, actor, id);
  if (!sale) throw new RuleError('NOT_FOUND', PENDING_SALE_NOT_FOUND_MESSAGE);
  return toPendingSale(sale);
}

const TAG = 'Ventas pendientes de aprobación';

export const createPendingSaleRoutes = (actors: ActorResolver) => [
  defineRoute({
    method: 'get',
    path: '/pending-sales',
    operationId: 'listPendingSales',
    tag: TAG,
    summary:
      'Ventas pendientes de aprobación, de la más reciente a la más antigua: las que pidió el administrador; todas las de la organización para el propietario',
    access: 'session',
    paginated: true,
    query: listFilters,
    responses: { 200: { description: 'Una página de ventas pendientes', schema: pageOf('PendingSalePage', pendingSaleSchema) } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const { cursor, limit, ...filters } = validate(listQuery, req.query);
    const page = await listPendingSales(prisma, actor, filters, { cursor, limit });
    return { status: 200, body: { data: page.data.map(toPendingSale), pageInfo: { nextCursor: page.nextCursor } } };
  }),
  defineRoute({
    method: 'get',
    path: '/pending-sales/count',
    operationId: 'countPendingSales',
    tag: TAG,
    summary: 'Cuántas ventas de la organización esperan aprobación; solo el propietario',
    access: 'session',
    problems: [403],
    responses: { 200: { description: 'Cuántas esperan', schema: pendingCount } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    return { status: 200, body: { pending: await countPendingSales(prisma, actor) } };
  }),
  defineRoute({
    method: 'get',
    path: '/pending-sales/:id',
    operationId: 'getPendingSale',
    tag: TAG,
    summary: 'Una venta pendiente con sus productos, pagos propuestos y lo que falta; 404 si no es de quien pregunta (salvo el propietario)',
    access: 'session',
    params: pendingParams,
    responses: { 200: { description: 'La venta pendiente', schema: pendingSaleSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const { id } = validate(pendingParams, req.params);
    const sale = await findPendingSale(prisma, actor, id);
    if (!sale) throw new RuleError('NOT_FOUND', PENDING_SALE_NOT_FOUND_MESSAGE);
    return { status: 200, body: toPendingSale(sale) };
  }),
  defineRoute({
    method: 'post',
    path: '/pending-sales',
    operationId: 'createPendingSale',
    tag: TAG,
    summary:
      'El administrador envía para aprobación una venta sin stock suficiente, en su turno abierto: no descuenta stock ni cobra nada hasta que el propietario la apruebe. 409 si el stock alcanza (se registra con `POST /sales`), sin turno abierto o con el turno en cierre; 403 para el propietario',
    access: 'session',
    body: pendingSaleRequest,
    idempotent: true,
    problems: [403, 409],
    responses: { 201: { description: 'La venta pendiente, con lo que falta', schema: pendingSaleSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const key = idempotencyKeyOf(req);
    const input = validate(pendingSaleRequest, req.body);
    return runIdempotent(prisma, actor, { key, operation: 'createPendingSale', payload: input }, async (tx) => {
      const { id } = await requestSaleApproval(tx, actor, {
        sellerId: input.sellerId,
        customerId: input.customerId,
        status: input.status === 'CREDIT' ? 'PENDING' : 'PAID',
        dueDate: input.dueDate ? businessDayStart(input.dueDate) : null,
        notes: input.notes,
        items: input.items,
        payments: input.payments,
      });
      return { status: 201 as const, body: await readBack(tx, actor, id) };
    });
  }),
  defineRoute({
    method: 'post',
    path: '/pending-sales/:id/withdraw',
    operationId: 'withdrawPendingSale',
    tag: TAG,
    summary:
      'Quien pidió la aprobación la retira mientras espera: queda cancelada y no registra nada. 403 si la retira otra persona (el propietario), 409 si ya no está pendiente',
    access: 'session',
    params: pendingParams,
    idempotent: true,
    problems: [403, 409],
    responses: { 200: { description: 'La venta pendiente, ya cancelada', schema: pendingSaleSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const key = idempotencyKeyOf(req);
    const { id } = validate(pendingParams, req.params);
    return runIdempotent(prisma, actor, { key, operation: 'withdrawPendingSale', payload: { id } }, async (tx) => {
      await withdrawPendingSale(tx, actor, id);
      return { status: 200 as const, body: await readBack(tx, actor, id) };
    });
  }),
  defineRoute({
    method: 'post',
    path: '/pending-sales/:id/approve',
    operationId: 'approvePendingSale',
    tag: TAG,
    summary:
      'El propietario aprueba: la venta se registra completa, con sus pagos, en el turno de quien la pidió, y por cada producto que falte en ese momento se crea una Entrada automática por venta sin stock. 409 si ya no está pendiente, si ese turno está en cierre o cerrado, si quien la pidió está dado de baja, si un producto fue borrado o si el cliente está desactivado',
    access: 'session',
    params: pendingParams,
    idempotent: true,
    problems: [403, 409],
    responses: { 200: { description: 'La venta pendiente, aprobada; `saleId` es la venta', schema: pendingSaleSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const key = idempotencyKeyOf(req);
    const { id } = validate(pendingParams, req.params);
    return runIdempotent(prisma, actor, { key, operation: 'approvePendingSale', payload: { id } }, async (tx) => {
      await approvePendingSale(tx, actor, id);
      return { status: 200 as const, body: await readBack(tx, actor, id) };
    });
  }),
  defineRoute({
    method: 'post',
    path: '/pending-sales/:id/reject',
    operationId: 'rejectPendingSale',
    tag: TAG,
    summary: 'El propietario rechaza: no se registra nada. 409 si ya no está pendiente',
    access: 'session',
    params: pendingParams,
    idempotent: true,
    problems: [403, 409],
    responses: { 200: { description: 'La venta pendiente, rechazada', schema: pendingSaleSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const key = idempotencyKeyOf(req);
    const { id } = validate(pendingParams, req.params);
    return runIdempotent(prisma, actor, { key, operation: 'rejectPendingSale', payload: { id } }, async (tx) => {
      await rejectPendingSale(tx, actor, id);
      return { status: 200 as const, body: await readBack(tx, actor, id) };
    });
  }),
];
