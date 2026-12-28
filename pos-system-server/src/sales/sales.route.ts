import { fromNodeHeaders } from 'better-auth/node';
import { z } from 'zod';
import type { ActorResolver } from '@pos/core/actor';
import { businessDayKey, businessDayStart } from '@pos/core/business-day';
import { prisma } from '@pos/core/db';
import { RuleError } from '@pos/core/errors';
import { runIdempotent } from '@pos/core/idempotency';
import {
  CANCEL_REASON_MAX_LENGTH,
  CANCEL_REASON_REQUIRED_MESSAGE,
  CANCEL_REASON_TOO_LONG_MESSAGE,
} from '@pos/core/cancel-reason';
import { cancelSale } from '@pos/core/sale-cancel';
import { createSaleApprovingShortages } from '@pos/core/pending-sales';
import {
  findSale,
  listOverdueTotal,
  listSales,
  SALE_NOT_FOUND_MESSAGE,
  type RecoveredWriteOff,
  type SaleDetail,
  type SaleListItem,
} from '@pos/core/sale-queries';
import { undoSaleWriteOff, writeOffSale } from '@pos/core/receivable-write-offs';
import { createSale } from '@pos/core/sales';
import { defineRoute } from '../contract/route.js';
import { component, pageInfoSchema, pageQuerySchema } from '../contract/schemas.js';
import { idempotencyKeyOf } from '../shared/infra/http/idempotency.js';
import { validate } from '../shared/infra/http/validate.js';

export const money = z.number().max(9_999_999_999.99, 'El monto es demasiado grande');
export const optionalText = (max: number) =>
  z.string().trim().max(max, `No puede superar ${max} caracteres`).nullish();

const saleStatus = z
  .enum(['PAID', 'CREDIT', 'CANCELLED'])
  .describe('`PAID` pagada, `CREDIT` a crédito (con saldo por cobrar o ya saldada por abonos), `CANCELLED` anulada');

const businessDay = z.iso.date('Usa el formato AAAA-MM-DD');

export const saleRequestFields = z.strictObject({
  sellerId: z.uuid().describe('Vendedor activo a quien se atribuye la venta'),
  customerId: z.uuid().nullish().describe('Cliente de la venta. Obligatorio a crédito; una venta pagada puede ir sin cliente'),
  status: z.enum(['PAID', 'CREDIT']).describe('`PAID`: los pagos suman el total. `CREDIT`: exige `customerId` y `dueDate`; los pagos son el pago inicial'),
  saleDate: z.iso
    .datetime({ offset: true, message: 'Usa una fecha y hora ISO 8601' })
    .optional()
    .describe('Fecha de una venta registrada tarde; sin ella, ahora. La app vende solo con la fecha de hoy'),
  dueDate: businessDay.nullish().describe('Vencimiento de la venta a crédito (AAAA-MM-DD)'),
  notes: optionalText(2000),
  items: z
    .array(
      z.strictObject({
        productId: z.uuid(),
        quantity: z.int('La cantidad debe ser un número entero').min(1, 'La cantidad debe ser mayor a 0').max(1_000_000),
        unitPrice: money
          .nonnegative('El precio no puede ser negativo')
          .optional()
          .describe('Solo el propietario cambia el precio; el administrador vende a precio de lista y otro precio es 403'),
      }),
    )
    .min(1, 'La venta debe tener al menos un artículo')
    .max(500),
  payments: z
    .array(
      z.strictObject({
        paymentMethodId: z.uuid().describe('Medio de pago activo; «Crédito» se rechaza'),
        amount: money.positive('El monto del pago debe ser mayor a 0'),
        reference: optionalText(255),
      }),
    )
    .max(50)
    .default([]),
});

const saleLine = saleRequestFields.shape.items.element;

const saleRequest = component(
  'CreateSaleRequest',
  saleRequestFields.extend({
    storeId: z
      .uuid()
      .optional()
      .describe('Tienda donde se vende; debe ser la del turno abierto propio. Sin ella, la de ese turno. El administrador solo la suya (403)'),
    items: z
      .array(
        saleLine.extend({
          unitMeasureId: z.uuid().nullish().describe('Unidad de medida en que se vende la línea, si se quiere guardar'),
        }),
      )
      .min(1, 'La venta debe tener al menos un artículo')
      .max(500),
    approveWithoutStock: z
      .boolean()
      .optional()
      .describe(
        'Solo el propietario: aprueba vender lo que falte. Se crea una Entrada automática por venta sin stock y la venta queda «Aprobada sin stock». Sin ella, un faltante es 409 con `shortages`',
      ),
  }),
);

const reference = z.object({ id: z.string(), name: z.string() });

const summaryFields = {
  id: z.string(),
  saleNumber: z.string().describe('Consecutivo de la tienda, como `A-000123`'),
  status: saleStatus,
  overdue: z.boolean().describe('Vencida: a crédito, con saldo por cobrar y la fecha de vencimiento ya pasada'),
  saleDate: z.string().describe('ISO 8601'),
  dueDate: z.string().nullable().describe('AAAA-MM-DD; solo a crédito'),
  total: z.number(),
  balance: z.number().describe('Saldo por cobrar: total menos pagos'),
  approvedWithoutStock: z
    .boolean()
    .describe('Aprobada sin stock: fue una venta pendiente que el propietario aprobó'),
  store: reference,
  seller: reference,
  customer: reference.nullable(),
  createdBy: z.object({ id: z.string(), name: z.string() }).describe('Quién la registró'),
  itemsCount: z.int().describe('Cuántas líneas de producto tiene'),
  writeOff: writeOffSchema
    .nullable()
    .describe('Saldo perdido vigente; `null` si no está perdido o si la venta está anulada. Una venta perdida no está vencida'),
};

export const writeOffSchema = component(
  'ReceivableWriteOff',
  z.object({
    reason: z.string().describe('Por qué se dio por perdido'),
    markedAt: z.string().describe('ISO 8601: cuándo se marcó'),
    markedBy: z.object({ id: z.string(), name: z.string() }).describe('Quién lo marcó: siempre un propietario'),
    lost: z
      .number()
      .describe('Lo que se dio por perdido: lo que faltaba al marcarlo, con los abonos de antes de la marca como están hoy'),
    recovered: z.number().describe('Lo que suman los abonos recibidos después de la marca'),
    stillLost: z.number().describe('Lo que sigue perdido: lo perdido menos lo recuperado'),
  }),
  'Saldo perdido vigente: lo que falta ya no cuenta en Cuentas por cobrar, lo vencido ni el Aviso de vencimientos. Sigue recibiendo abonos, que cuentan como recuperados',
);

export const writeOffRequest = component(
  'WriteOffRequest',
  z.strictObject({
    reason: z
      .string('Escribe el motivo: te ayuda a recordar qué pasó')
      .trim()
      .min(1, 'Escribe el motivo: te ayuda a recordar qué pasó')
      .max(500, 'El motivo admite hasta 500 caracteres')
      .describe('Por qué no se va a cobrar; queda en la venta o el saldo inicial y en la Bitácora'),
  }),
  'Dar por perdido todo lo que falta',
);

export const toWriteOff = (writeOff: RecoveredWriteOff | null): z.output<typeof writeOffSchema> | null =>
  writeOff && {
    reason: writeOff.reason,
    markedAt: writeOff.markedAt.toISOString(),
    markedBy: writeOff.markedBy,
    lost: writeOff.lost,
    recovered: writeOff.recovered,
    stillLost: writeOff.stillLost,
  };

export const recoveredField = z.boolean().describe('Entró después de dar el saldo por perdido: cuenta como recuperado');

export const saleSummary = component('SaleSummary', z.object(summaryFields), 'Venta de la lista');

export const saleSchema = component(
  'Sale',
  z.object({
    ...summaryFields,
    customer: reference
      .extend({
        email: z.string().nullable(),
        phone: z.string().nullable(),
        document: z.string().nullable(),
        documentType: z.string().nullable(),
      })
      .nullable(),
    subtotal: z.number().describe('Suma de las líneas antes de ajustes'),
    notes: z.string().nullable(),
    paid: z.number().describe('Lo que suman sus pagos'),
    shiftId: z.string(),
    cashInClosedShifts: z
      .number()
      .describe('Efectivo cobrado en turnos ya cerrados: lo que saldría como devolución al anularla; 0 si está anulada'),
    items: z.array(
      z.object({
        id: z.string(),
        productId: z.string(),
        productName: z.string(),
        quantity: z.int(),
        unitPrice: z.number(),
        subtotal: z.number(),
        product: z
          .object({
            image: z.string().nullable(),
            description: z.string().nullable(),
            unitMeasure: z.object({ abbreviation: z.string() }).nullable(),
            volume: z.number().nullable(),
            alcoholGrade: z.number().nullable(),
            size: z.string().nullable(),
            color: z.string().nullable(),
          })
          .describe('Lo que se muestra del producto, nunca su costo'),
      }),
    ),
    payments: z.array(
      z.object({
        id: z.string(),
        amount: z.number(),
        reference: z.string().nullable(),
        notes: z.string().nullable(),
        paymentDate: z.string().describe('ISO 8601'),
        shiftId: z.string().describe('Turno donde entró el dinero'),
        shiftStatus: z.enum(['OPEN', 'CLOSING', 'CLOSED']).describe('Estado de ese turno'),
        lockReason: z
          .string()
          .nullable()
          .describe(
            'Por qué quien pregunta no puede corregir ni borrar el abono, por su turno o su rol; `null` si puede. Una venta anulada no deja cambiar ninguno',
          ),
        paymentMethod: z.object({
          id: z.string(),
          name: z.string(),
          type: z.enum(['CASH', 'CARD', 'TRANSFER', 'CREDIT', 'CHECK', 'OTHER']),
        }),
        recovered: recoveredField,
      }),
    ),
    createdAt: z.string().describe('ISO 8601'),
  }),
  'Una venta con sus productos y pagos',
);

type SaleBody = z.output<typeof saleSchema>;

export const toSummaryStatus = (status: SaleListItem['status']) =>
  status === 'PAID' || status === 'CANCELLED' ? status : 'CREDIT';

export const toSummary = (sale: SaleListItem | SaleDetail): z.output<typeof saleSummary> => ({
  id: sale.id,
  saleNumber: sale.saleNumber,
  status: toSummaryStatus(sale.status),
  overdue: sale.overdue,
  saleDate: sale.saleDate.toISOString(),
  dueDate: sale.dueDate && businessDayKey(sale.dueDate),
  total: sale.total.toNumber(),
  balance: sale.balance.toNumber(),
  approvedWithoutStock: sale.pendingSale !== null,
  store: sale.store,
  seller: sale.seller,
  customer: sale.customer && {
    id: sale.customer.id,
    name: `${sale.customer.firstName} ${sale.customer.lastName}`.trim(),
  },
  createdBy: sale.user,
  itemsCount: '_count' in sale ? sale._count.saleItems : sale.saleItems.length,
  writeOff: toWriteOff(sale.writeOff),
});

export const toSale = (sale: SaleDetail): SaleBody => ({
  ...toSummary(sale),
  customer: sale.customer && {
    id: sale.customer.id,
    name: `${sale.customer.firstName} ${sale.customer.lastName}`.trim(),
    email: sale.customer.email,
    phone: sale.customer.phone,
    document: sale.customer.document,
    documentType: sale.customer.documentType,
  },
  subtotal: sale.subtotal.toNumber(),
  notes: sale.notes,
  paid: sale.paid.toNumber(),
  shiftId: sale.shiftId,
  cashInClosedShifts: sale.cashInClosedShifts.toNumber(),
  items: sale.saleItems.map((item) => ({
    id: item.id,
    productId: item.productId,
    productName: item.product.name,
    quantity: item.quantity,
    unitPrice: item.unitPrice.toNumber(),
    subtotal: item.subtotal.toNumber(),
    product: {
      image: item.product.image,
      description: item.product.description,
      unitMeasure: item.product.unitMeasure,
      volume: item.product.volume,
      alcoholGrade: item.product.alcoholGrade,
      size: item.product.size,
      color: item.product.color,
    },
  })),
  payments: sale.salePayments.map((payment) => ({
    id: payment.id,
    amount: payment.amount.toNumber(),
    reference: payment.reference,
    notes: payment.notes,
    paymentDate: payment.paymentDate.toISOString(),
    shiftId: payment.shiftId,
    shiftStatus: payment.shift.status,
    lockReason: payment.lockReason,
    paymentMethod: payment.paymentMethod,
    recovered: payment.recovered,
  })),
  createdAt: sale.createdAt.toISOString(),
});

const listFilters = z.object({
  from: businessDay.optional().describe('Desde este día, incluido (AAAA-MM-DD, hora de Colombia)'),
  to: businessDay.optional().describe('Hasta este día, incluido (AAAA-MM-DD, hora de Colombia)'),
  status: z
    .enum(['PAID', 'CREDIT', 'OVERDUE', 'CANCELLED'])
    .optional()
    .describe('`PAID` pagadas, `CREDIT` a crédito (incluye las vencidas), `OVERDUE` vencidas, `CANCELLED` anuladas'),
  storeId: z.uuid().optional().describe('Solo las de esta tienda; el administrador solo puede pedir la suya'),
  customerId: z.uuid().optional().describe('Solo las de este cliente'),
  search: z
    .string()
    .trim()
    .max(100)
    .optional()
    .describe('Busca en el número de la venta, las notas y el nombre o correo del cliente, sin distinguir mayúsculas'),
  minTotal: z.coerce.number().nonnegative().optional().describe('Total desde este monto, incluido'),
  maxTotal: z.coerce.number().nonnegative().optional().describe('Total hasta este monto, incluido'),
});

const listQuery = pageQuerySchema.extend(listFilters.shape);

const saleParams = z.object({ id: z.uuid().describe('Identificador de la venta') });

const cancelRequest = component(
  'CancelSaleRequest',
  z.strictObject({
    reason: z
      .string(CANCEL_REASON_REQUIRED_MESSAGE)
      .trim()
      .min(1, CANCEL_REASON_REQUIRED_MESSAGE)
      .max(CANCEL_REASON_MAX_LENGTH, CANCEL_REASON_TOO_LONG_MESSAGE)
      .describe('Por qué se anula; queda en las notas de la venta y en la auditoría'),
  }),
);

const salePage = component(
  'SalePage',
  z.object({
    data: z.array(saleSummary),
    pageInfo: pageInfoSchema,
    overdue: z
      .object({
        total: z.number().describe('Lo que falta por cobrar: la suma del saldo de cada venta vencida'),
        salesCount: z.int().describe('Cuántas ventas vencidas'),
        customersCount: z.int().describe('De cuántos clientes distintos, sin contar las ventas sin cliente'),
        withoutCustomerCount: z.int().describe('Cuántas de esas ventas no tienen cliente'),
      })
      .nullable()
      .describe(
        'Con `status=OVERDUE`: lo que los clientes deben por todas las ventas vencidas que cumplen los filtros, de todas las páginas y dentro de lo que la persona puede ver; `null` con cualquier otro estado',
      ),
  }),
);

const TAG = 'Ventas';

export const createSaleRoutes = (actors: ActorResolver) => [
  defineRoute({
    method: 'get',
    path: '/sales',
    operationId: 'listSales',
    tag: TAG,
    summary:
      'Ventas de la más reciente a la más antigua: las de su tienda para el administrador, las de todas para el propietario',
    access: 'session',
    paginated: true,
    query: listFilters,
    responses: { 200: { description: 'Una página de ventas', schema: salePage } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const { cursor, limit, ...filters } = validate(listQuery, req.query);
    const page = await listSales(prisma, actor, filters, { cursor, limit });
    const overdue = await listOverdueTotal(prisma, actor, filters);
    return {
      status: 200,
      body: {
        data: page.data.map(toSummary),
        pageInfo: { nextCursor: page.nextCursor },
        overdue: overdue && {
          total: overdue.total.toNumber(),
          salesCount: overdue.salesCount,
          customersCount: overdue.customersCount,
          withoutCustomerCount: overdue.withoutCustomerCount,
        },
      },
    };
  }),
  defineRoute({
    method: 'get',
    path: '/sales/:id',
    operationId: 'getSale',
    tag: TAG,
    summary: 'Una venta con sus productos, pagos y saldo por cobrar; 404 si no es de una tienda que pueda ver',
    access: 'session',
    params: saleParams,
    responses: { 200: { description: 'La venta', schema: saleSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const { id } = validate(saleParams, req.params);
    const sale = await findSale(prisma, actor, id);
    if (!sale) throw new RuleError('NOT_FOUND', SALE_NOT_FOUND_MESSAGE);
    return { status: 200, body: toSale(sale) };
  }),
  defineRoute({
    method: 'post',
    path: '/sales',
    operationId: 'createSale',
    tag: TAG,
    summary:
      'Vender en el turno abierto propio, en su tienda: pagada con pagos que suman el total, o a crédito con cliente y vencimiento. 422 si a crédito falta el cliente o el vencimiento, o si el cliente está desactivado; 409 sin turno abierto, con el turno en cierre o sin stock (con `shortages`; el propietario la repite con `approveWithoutStock` para aprobarla); 403 si el administrador cambia el precio o envía `approveWithoutStock`',
    access: 'session',
    body: saleRequest,
    idempotent: true,
    problems: [403, 409],
    responses: { 201: { description: 'La venta registrada, con su número', schema: saleSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const key = idempotencyKeyOf(req);
    const input = validate(saleRequest, req.body);
    return runIdempotent(prisma, actor, { key, operation: 'createSale', payload: input }, async (tx) => {
      const create = input.approveWithoutStock ? createSaleApprovingShortages : createSale;
      const { id } = await create(tx, actor, {
        storeId: input.storeId,
        sellerId: input.sellerId,
        customerId: input.customerId,
        status: input.status === 'CREDIT' ? 'PENDING' : 'PAID',
        saleDate: input.saleDate === undefined ? undefined : new Date(input.saleDate),
        dueDate: input.dueDate ? businessDayStart(input.dueDate) : null,
        notes: input.notes,
        items: input.items,
        payments: input.payments,
      });
      const sale = await findSale(tx, actor, id);
      if (!sale) throw new RuleError('NOT_FOUND', SALE_NOT_FOUND_MESSAGE);
      return { status: 201 as const, body: toSale(sale) };
    });
  }),
  defineRoute({
    method: 'post',
    path: '/sales/:id/cancel',
    operationId: 'cancelSale',
    tag: TAG,
    summary:
      'Anular la venta completa: vuelve el stock y el efectivo de turnos abiertos deja de contar; el de turnos cerrados sale como devolución del turno abierto de quien anula. El propietario anula cualquiera; el administrador, solo las de su turno abierto (403). 409 si ya está anulada, si falta el turno para la devolución o si el turno de la venta o el de un cobro está en cierre',
    access: 'session',
    params: saleParams,
    body: cancelRequest,
    idempotent: true,
    problems: [403, 409],
    responses: { 200: { description: 'La venta, ya anulada', schema: saleSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const key = idempotencyKeyOf(req);
    const { id } = validate(saleParams, req.params);
    const input = validate(cancelRequest, req.body);
    return runIdempotent(prisma, actor, { key, operation: 'cancelSale', payload: { id, ...input } }, async (tx) => {
      await cancelSale(tx, actor, id, input);
      const sale = await findSale(tx, actor, id);
      if (!sale) throw new RuleError('NOT_FOUND', SALE_NOT_FOUND_MESSAGE);
      return { status: 200 as const, body: toSale(sale) };
    });
  }),
  defineRoute({
    method: 'post',
    path: '/sales/:id/write-off',
    operationId: 'writeOffSale',
    tag: TAG,
    summary:
      'Dar por perdido todo lo que falta de una venta a crédito, vencida o no, con su motivo. No cambia el stock, los abonos, el turno ni el estado de la venta, y funciona aunque su turno esté cerrado: deja de sumar en Cuentas por cobrar, lo vencido y el Aviso de vencimientos, y no recibe abonos mientras siga perdido. Bloquea la venta antes de leer sus abonos. Queda en la Bitácora. 409 si está pagada, anulada o ya perdida. Solo el propietario (403)',
    access: 'session',
    params: saleParams,
    body: writeOffRequest,
    idempotent: true,
    problems: [403, 409],
    responses: { 201: { description: 'La venta con su saldo perdido', schema: saleSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const key = idempotencyKeyOf(req);
    const { id } = validate(saleParams, req.params);
    const input = validate(writeOffRequest, req.body);
    return runIdempotent(prisma, actor, { key, operation: 'writeOffSale', payload: { id, ...input } }, async (tx) => {
      await writeOffSale(tx, actor, id, input);
      const sale = await findSale(tx, actor, id);
      if (!sale) throw new RuleError('NOT_FOUND', SALE_NOT_FOUND_MESSAGE);
      return { status: 201 as const, body: toSale(sale) };
    });
  }),
  defineRoute({
    method: 'delete',
    path: '/sales/:id/write-off',
    operationId: 'undoSaleWriteOff',
    tag: TAG,
    summary:
      'Deshacer el saldo perdido: lo que falta vuelve a deber con su vencimiento de siempre. La marca queda en el historial y la venta se puede volver a dar por perdido. Queda en la Bitácora. Sin `Idempotency-Key`. 409 si no está perdido. Solo el propietario (403)',
    access: 'session',
    params: saleParams,
    problems: [403, 409],
    responses: { 200: { description: 'La venta otra vez por cobrar', schema: saleSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const { id } = validate(saleParams, req.params);
    const sale = await prisma.$transaction(async (tx) => {
      await undoSaleWriteOff(tx, actor, id);
      return findSale(tx, actor, id);
    });
    if (!sale) throw new RuleError('NOT_FOUND', SALE_NOT_FOUND_MESSAGE);
    return { status: 200, body: toSale(sale) };
  }),
];
