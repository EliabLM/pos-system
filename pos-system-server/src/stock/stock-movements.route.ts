import { fromNodeHeaders } from 'better-auth/node';
import { z } from 'zod';
import type { ActorResolver } from '@pos/core/actor';
import { prisma } from '@pos/core/db';
import { runIdempotent } from '@pos/core/idempotency';
import {
  deleteLastStockMovement,
  listStockMovements,
  readStockMovement,
  MAX_MOVEMENT_ITEMS,
  MAX_MOVEMENT_QUANTITY,
  recordStockMovements,
  type StockMovementKind,
  type StockMovementView,
} from '@pos/core/stock-movements';
import { defineRoute } from '../contract/route.js';
import { component, pageInfoSchema, pageQuerySchema } from '../contract/schemas.js';
import { idempotencyKeyOf } from '../shared/infra/http/idempotency.js';
import { validate } from '../shared/infra/http/validate.js';

const movementType = z
  .enum(['IN', 'OUT', 'ADJUSTMENT'])
  .describe('`IN` Entrada, `OUT` Salida, `ADJUSTMENT` Ajuste. En la interfaz se dice Entrada, Salida y Ajuste');

const stockMovement = component(
  'StockMovement',
  z.object({
    id: z.string(),
    type: movementType,
    quantity: z.int().describe('Unidades que entraron o salieron; en un Ajuste, las contadas'),
    previousStock: z.int().describe('Stock del producto antes del movimiento'),
    newStock: z.int().describe('Stock del producto después del movimiento'),
    reason: z.string().nullable().describe('Motivo'),
    reference: z.string().nullable().describe('Referencia, como el número de una venta o de una compra'),
    storeId: z.string().nullable().describe('Tienda donde ocurrió, si se indicó'),
    createdAt: z.string().describe('Fecha y hora del registro (ISO 8601)'),
    product: z.object({
      id: z.string(),
      name: z.string(),
      sku: z.string().nullable(),
      imageUrl: z.string().nullable().describe('URL absoluta de la imagen del producto; `null` sin imagen'),
    }),
    user: z
      .object({ id: z.string(), name: z.string(), email: z.string() })
      .nullable()
      .describe('Quién lo registró'),
  }),
  'Movimiento de stock: Entrada, Salida o Ajuste',
);

const recordedMovements = component(
  'RecordedStockMovements',
  z.object({ movements: z.array(stockMovement).describe('Un movimiento por producto') }),
);

const optionalText = z
  .string()
  .trim()
  .max(255, 'No puede superar 255 caracteres')
  .nullish();

const requestOf = (id: string, quantity: z.ZodInt, description: string) =>
  component(
    id,
    z.strictObject({
      items: z
        .array(z.strictObject({ productId: z.uuid(), quantity }))
        .min(1, 'Envía al menos un producto')
        .max(MAX_MOVEMENT_ITEMS, `Como máximo ${MAX_MOVEMENT_ITEMS} productos`),
      reason: optionalText.describe('Motivo, como «Llegó sin compra» o «Producto dañado»'),
      reference: optionalText.describe('Referencia libre'),
      storeId: z.uuid().nullish().describe('Tienda donde ocurre, opcional: el stock es de la organización'),
    }),
    description,
  );

const units = z.int('La cantidad debe ser un número entero').max(MAX_MOVEMENT_QUANTITY);
const entryRequest = requestOf(
  'StockEntryRequest',
  units.min(1, 'La cantidad debe ser mayor a 0').describe('Unidades que entran'),
  'Entrada de stock de uno o varios productos',
);
const exitRequest = requestOf(
  'StockExitRequest',
  units.min(1, 'La cantidad debe ser mayor a 0').describe('Unidades que salen'),
  'Salida de stock de uno o varios productos',
);
const adjustmentRequest = requestOf(
  'StockAdjustmentRequest',
  units.min(0, 'La cantidad contada no puede ser negativa').describe('Unidades contadas: el stock queda en este número'),
  'Ajuste de stock de uno o varios productos a la cantidad contada',
);

const businessDay = z.iso.date('Usa el formato AAAA-MM-DD');
const movementQuery = z.object({
  page: z.coerce
    .number()
    .int()
    .min(1)
    .optional()
    .describe('Número de página, desde 1, para saltar a una página sin recorrer las anteriores; no se combina con `cursor`'),
  productId: z.uuid().optional().describe('Solo los de este producto'),
  type: movementType.optional().describe('Solo los de este tipo'),
  userId: z.uuid().optional().describe('Solo los que registró esta persona'),
  search: z
    .string()
    .trim()
    .max(100, 'No puede superar 100 caracteres')
    .optional()
    .describe('Texto en el motivo, la referencia o el nombre del producto, sin distinguir mayúsculas'),
  from: businessDay.optional().describe('Desde este día, incluido (AAAA-MM-DD, hora de Colombia)'),
  to: businessDay.optional().describe('Hasta este día, incluido (AAAA-MM-DD, hora de Colombia)'),
});

const listQuery = pageQuerySchema
  .extend(movementQuery.shape)
  .refine(({ cursor, page }) => !(cursor && page), { message: 'Usa `cursor` o `page`, no los dos', path: ['page'] });

const movementParams = z.object({ id: z.uuid().describe('Identificador del movimiento') });

const movementPage = component(
  'StockMovementPage',
  z.object({
    data: z.array(stockMovement),
    pageInfo: pageInfoSchema,
    summary: z
      .object({ count: z.int().describe('Cuántos movimientos cumplen los filtros, en todas las páginas') })
      .describe('Totales de lo filtrado, no solo de esta página'),
  }),
  'Una página de movimientos con cuántos cumplen los filtros',
);

const movementDetail = component(
  'StockMovementDetail',
  stockMovement.extend({
    source: z
      .object({ type: z.enum(['sale', 'purchase']), id: z.string(), number: z.string() })
      .nullable()
      .describe('La venta o la compra que lo generó; `null` si se registró a mano'),
    deletion: z
      .object({
        allowed: z.boolean(),
        reason: z.string().nullable().describe('Por qué no se puede eliminar; `null` si se puede'),
      })
      .describe('Si `DELETE` lo aceptaría'),
  }),
  'Un movimiento de stock con su origen y si se puede eliminar',
);

const deletedMovement = component(
  'DeletedStockMovement',
  z.object({
    productId: z.string(),
    currentStock: z.int().describe('Stock del producto tras revertir el movimiento'),
  }),
);

const movementMapper =
  (imageUrl: (stored: string) => string) =>
  ({ product: { image, ...product }, ...row }: StockMovementView): z.output<typeof stockMovement> => ({
    ...row,
    product: { ...product, imageUrl: image ? imageUrl(image) : null },
    createdAt: row.createdAt.toISOString(),
  });

const TAG = 'Inventario';
const OWNER = { roles: ['OWNER'] } as const;

const writeRoute = (
  actors: ActorResolver,
  toMovement: ReturnType<typeof movementMapper>,
  type: StockMovementKind,
  spec: { path: `/${string}`; operationId: string; summary: string; body: typeof entryRequest },
) =>
  defineRoute({
    method: 'post',
    path: spec.path,
    operationId: spec.operationId,
    tag: TAG,
    summary: spec.summary,
    access: 'session',
    body: spec.body,
    idempotent: true,
    problems: [409],
    responses: { 201: { description: 'Los movimientos registrados', schema: recordedMovements } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const key = idempotencyKeyOf(req);
    const input = validate(spec.body, req.body);
    return runIdempotent(prisma, actor, { key, operation: spec.operationId, payload: input }, async (tx) => ({
      status: 201 as const,
      body: { movements: (await recordStockMovements(tx, actor, { type, ...input })).map(toMovement) },
    }));
  });

export const createStockMovementRoutes = (actors: ActorResolver, imageUrl: (stored: string) => string) => {
  const toMovement = movementMapper(imageUrl);
  return [
  defineRoute({
    method: 'get',
    path: '/stock-movements',
    operationId: 'listStockMovements',
    tag: TAG,
    summary: 'Movimientos de stock, del más reciente al más antiguo. Solo el propietario',
    access: 'session',
    paginated: true,
    query: movementQuery,
    responses: { 200: { description: 'Una página de movimientos', schema: movementPage } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { cursor, limit, page: pageNumber, ...filters } = validate(listQuery, req.query);
    const page = await listStockMovements(prisma, actor, filters, { cursor, limit, pageNumber });
    return {
      status: 200,
      body: {
        data: page.data.map(toMovement),
        pageInfo: { nextCursor: page.nextCursor },
        summary: { count: page.total },
      },
    };
  }),
  defineRoute({
    method: 'get',
    path: '/stock-movements/:id',
    operationId: 'getStockMovement',
    tag: TAG,
    summary:
      'Un movimiento de stock, con la venta o la compra que lo generó y si se puede eliminar. Solo el propietario',
    access: 'session',
    params: movementParams,
    responses: { 200: { description: 'El movimiento', schema: movementDetail } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { id } = validate(movementParams, req.params);
    const movement = await readStockMovement(prisma, actor, id);
    return { status: 200, body: { ...toMovement(movement), source: movement.source, deletion: movement.deletion } };
  }),
  writeRoute(actors, toMovement, 'IN', {
    path: '/stock-movements/entries',
    operationId: 'recordStockEntry',
    summary: 'Registrar una Entrada: suma las unidades al stock de cada producto. Solo el propietario',
    body: entryRequest,
  }),
  writeRoute(actors, toMovement, 'OUT', {
    path: '/stock-movements/exits',
    operationId: 'recordStockExit',
    summary:
      'Registrar una Salida (daño, pérdida, consumo): resta las unidades. 409 si a algún producto no le alcanza el stock. Solo el propietario',
    body: exitRequest,
  }),
  writeRoute(actors, toMovement, 'ADJUSTMENT', {
    path: '/stock-movements/adjustments',
    operationId: 'recordStockAdjustment',
    summary: 'Registrar un Ajuste: el stock de cada producto queda en la cantidad contada, aunque sea 0. Solo el propietario',
    body: adjustmentRequest,
  }),
  defineRoute({
    method: 'delete',
    path: '/stock-movements/:id',
    operationId: 'deleteStockMovement',
    tag: TAG,
    summary:
      'Eliminar el último movimiento de un producto y devolverle el stock que tenía antes. 409 si no es el último o si no se registró a mano (viene de una venta, de su anulación, de una compra o es una Entrada automática por venta sin stock). Solo el propietario',
    access: 'session',
    params: movementParams,
    problems: [409],
    responses: { 200: { description: 'El stock del producto como quedó', schema: deletedMovement } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { id } = validate(movementParams, req.params);
    return { status: 200, body: await deleteLastStockMovement(prisma, actor, id) };
  }),
];
};
