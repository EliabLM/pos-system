import { fromNodeHeaders } from 'better-auth/node';
import { z } from 'zod';
import type { ActorResolver } from '@pos/core/actor';
import { prisma } from '@pos/core/db';
import { RuleError } from '@pos/core/errors';
import { runIdempotent } from '@pos/core/idempotency';
import {
  cancelPurchase,
  createPurchase,
  findPurchase,
  listPurchases,
  PURCHASE_NOT_FOUND_MESSAGE,
  receivePurchase,
  type PurchaseListItem,
  type PurchaseWithRelations,
  type ReceivedPurchase,
} from '@pos/core/purchases';
import { businessDayKey } from '@pos/core/business-day';
import {
  createOpeningBalance,
  deleteOpeningBalance,
  markPurchaseStillOwed,
  undoPurchaseStillOwed,
  updateOpeningBalance,
} from '@pos/core/opening-balances';
import { PAYMENT_PLAN_FREQUENCIES } from '@pos/core/payment-plan';
import { removePurchasePaymentPlan, setPurchasePaymentPlan } from '@pos/core/payment-plans';
import { purchasePayable } from '@pos/core/purchase-payable';
import {
  deletePurchaseDiscount,
  recordPurchaseDiscount,
  toSupplierDiscountView,
  updatePurchaseDiscount,
  type SupplierDiscountView,
} from '@pos/core/supplier-discounts';
import {
  deletePurchasePayment,
  recordPurchasePayment,
  toSupplierPaymentView,
  updatePurchasePayment,
  type SupplierPaymentView,
} from '@pos/core/supplier-payments';
import type { PaymentReceiptRef } from '@pos/core/payment-receipts';
import { defineRoute } from '../contract/route.js';
import { component, pageOf, pageQuerySchema } from '../contract/schemas.js';
import { hasChanges, NO_CHANGES_MESSAGE } from '../shared/infra/http/fields.js';
import { idempotencyKeyOf } from '../shared/infra/http/idempotency.js';
import { validate } from '../shared/infra/http/validate.js';
import { money, optionalText } from '../sales/sales.route.js';

const statusSchema = z
  .enum(['PENDING', 'RECEIVED', 'CANCELLED'])
  .describe('`PENDING` pendiente, `RECEIVED` recibida, `CANCELLED` cancelada');

export const kindSchema = z
  .enum(['PURCHASE', 'OPENING_BALANCE'])
  .describe('`PURCHASE` compra con sus productos; `OPENING_BALANCE` saldo inicial: lo que ya se le debía al proveedor antes de POS, sin productos ni stock, que se paga igual que una compra');

const kindShape = {
  kind: kindSchema,
  stillOwed: z
    .boolean()
    .describe('Compra recibida antes de Cuentas por pagar que el propietario marcó con Todavía la debo; se puede deshacer mientras no tenga pagos'),
  balanceDate: z.iso
    .date()
    .nullable()
    .describe('Día del saldo inicial (AAAA-MM-DD, Colombia); `null` en una compra'),
};

export const paymentStatusSchema = z
  .enum(['PAID', 'OWING', 'NO_PAYMENT_DATA'])
  .nullable()
  .describe(
    '`PAID` pagada, `OWING` con saldo por pagar, `NO_PAYMENT_DATA` sin datos de pago (recibida antes de registrar pagos en POS: no suma a lo que se debe ni admite pagos); `null` si está pendiente o cancelada, porque todavía no debe nada',
  );

const payableShape = {
  paid: z.number().describe('Suma de sus pagos, anticipos incluidos'),
  discounted: z.number().describe('Suma de sus rebajas del proveedor: bajan el saldo, pero no son pagos'),
  balance: z
    .number()
    .describe('Saldo por pagar: el total menos lo pagado y lo rebajado si está recibida y con datos de pago; si no, 0'),
  paymentStatus: paymentStatusSchema,
  overdue: z
    .number()
    .describe('Lo vencido: la parte sin cubrir de las cuotas cuyo día ya terminó en Colombia. Sin plan, siempre 0'),
};

const frequencySchema = z
  .enum(PAYMENT_PLAN_FREQUENCIES)
  .describe('`ONCE` una sola vez, `WEEKLY` semanal, `BIWEEKLY` quincenal (15 días), `MONTHLY` mensual (conserva el día; si el mes no lo tiene, el último)');

export const planSchema = component(
  'PaymentPlan',
  z.object({
    frequency: frequencySchema,
    installmentAmount: z.number().nullable().describe('Valor de cada cuota; la última es lo que reste. `null` si es una sola vez'),
    firstDate: z.iso.date().describe('Día de la primera cuota (AAAA-MM-DD); puede ser pasado. Los pagos con fecha anterior bajan lo que reparten las cuotas; los de ese día en adelante cubren cuotas, primero la más vieja'),
  }),
  'Plan de pagos: solo la regla; las cuotas se calculan',
);

const installmentSchema = component(
  'PaymentPlanInstallment',
  z.object({
    number: z.int(),
    dueDate: z.iso.date().describe('Día en que vence (AAAA-MM-DD, Colombia)'),
    amount: z.number().describe('Valor de la cuota'),
    pending: z.number().describe('Lo que falta por cubrir de esta cuota'),
    status: z
      .enum(['PAID', 'OVERDUE', 'UPCOMING'])
      .describe('`PAID` cubierta, `OVERDUE` vencida (su día ya terminó y le falta algo), `UPCOMING` por venir'),
  }),
  'Cuota calculada de un plan de pagos',
);

const planShape = {
  plan: planSchema.nullable().describe('El plan de pagos, o `null` si se paga cuando se pueda'),
  installments: z
    .array(installmentSchema)
    .describe('Las cuotas: el plan cubre el saldo que había al definirlo y los pagos posteriores cubren la más vieja primero'),
  nextInstallment: z
    .object({ dueDate: z.iso.date(), amount: z.number().describe('Lo que falta de esa cuota') })
    .nullable()
    .describe('La próxima cuota por venir, o `null`'),
};

export const paymentReceiptSchema = component(
  'PaymentReceipt',
  z.object({
    id: z.string(),
    url: z.string().describe('URL absoluta de la foto en la API: solo la abre un propietario de la organización con sesión'),
    createdAt: z.iso.datetime().describe('Cuándo se agregó a este pago'),
  }),
  'Soporte de pago: una foto del recibo firmado o de la transferencia',
);

const supplierPaymentSchema = component(
  'SupplierPayment',
  z.object({
    id: z.string(),
    paymentDate: z.iso.date().describe('Día del pago en Colombia (AAAA-MM-DD)'),
    amount: z.number().describe('Monto en COP'),
    paymentMethod: z.object({
      id: z.string(),
      name: z.string(),
      type: z.enum(['CASH', 'CARD', 'TRANSFER', 'CREDIT', 'CHECK', 'OTHER']),
    }),
    notes: z.string().nullable(),
    createdBy: z.object({ id: z.string(), name: z.string() }).describe('Quién lo registró'),
    createdAt: z.iso.datetime(),
    receipts: z.array(paymentReceiptSchema).describe('Sus soportes, hasta 3, del primero que se agregó al último'),
  }),
  'Pago a proveedor: plata que el propietario entregó por una compra. No pasa por la caja ni por un turno',
);

const supplierRef = component('PurchaseSupplier', z.object({ id: z.string(), name: z.string() }));

const supplierDetail = component(
  'PurchaseSupplierDetail',
  supplierRef.extend({
    contactName: z.string().nullable(),
    taxId: z.string().nullable(),
    email: z.string().nullable(),
  }),
  'Proveedor de una compra con sus datos de contacto',
);

const purchaseItem = component(
  'PurchaseItem',
  z.object({
    id: z.string(),
    productId: z.string(),
    productName: z.string(),
    quantity: z.int(),
    unitCost: z.number().describe('Costo unitario de la compra'),
    subtotal: z.number(),
  }),
);

const supplierDiscountSchema = component(
  'SupplierDiscount',
  z.object({
    id: z.string(),
    discountDate: z.iso.date().describe('Día en que se registró la rebaja en Colombia (AAAA-MM-DD)'),
    amount: z.number().describe('Monto en COP'),
    reason: z.string().describe('Por qué el proveedor la hizo'),
    createdBy: z.object({ id: z.string(), name: z.string() }).describe('Quién la registró'),
    createdAt: z.iso.datetime(),
  }),
  'Rebaja del proveedor: lo que descuenta de lo que se le debe. Baja el saldo por pagar, pero no es un pago ni toca el stock, el costo promedio, la caja ni los reportes de dinero',
);

const purchaseSchema = component(
  'Purchase',
  z.object({
    id: z.string(),
    purchaseNumber: z.string().describe('`COMP-AAAAMMDD-0001` (un saldo inicial, `SALDO-AAAAMMDD-0001`), por día de Colombia'),
    status: statusSchema,
    ...kindShape,
    total: z.number().describe('Suma de los subtotales, calculada por el servidor'),
    purchaseDate: z.iso.datetime(),
    receivedDate: z.iso.datetime().nullable(),
    notes: z.string().nullable().describe('Al cancelarla, termina con `CANCELADO: <motivo>`'),
    supplier: supplierDetail,
    items: z.array(purchaseItem),
    ...payableShape,
    ...planShape,
    payments: z.array(supplierPaymentSchema).describe('Sus pagos, del más antiguo al más reciente por fecha'),
    discounts: z.array(supplierDiscountSchema).describe('Sus rebajas, de la más antigua a la más reciente'),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  }),
  'Compra a un proveedor con sus productos, lo pagado y su saldo por pagar',
);

const purchaseSummary = component(
  'PurchaseSummary',
  z.object({
    id: z.string(),
    purchaseNumber: z.string(),
    status: statusSchema,
    ...kindShape,
    total: z.number(),
    purchaseDate: z.iso.datetime(),
    receivedDate: z.iso.datetime().nullable(),
    supplier: supplierRef,
    itemCount: z.int().describe('Cuántos productos tiene'),
    ...payableShape,
    createdAt: z.iso.datetime(),
  }),
  'Compra de una lista',
);

const belowCostItem = component(
  'PurchaseBelowCostProduct',
  z.object({
    id: z.string(),
    name: z.string(),
    previousCost: z.number().describe('Costo promedio antes de esta recepción'),
    costPrice: z.number().describe('Costo promedio después de esta recepción'),
    salePrice: z.number(),
    lossPerUnit: z.number().describe('Costo promedio menos precio de venta'),
    alreadyBelowCost: z.boolean().describe('Ya tenía Precio bajo el costo antes de esta recepción'),
  }),
);

const receivedPurchaseSchema = component(
  'ReceivedPurchase',
  purchaseSchema.extend({
    belowCost: z
      .array(belowCostItem)
      .describe('Productos de esta compra con Precio bajo el costo después de recibirla, el que más pierde primero'),
  }),
  'Compra recibida y sus productos con Precio bajo el costo',
);

const createRequest = component(
  'CreatePurchaseRequest',
  z.strictObject({
    supplierId: z.uuid().describe('Proveedor de la organización'),
    purchaseDate: z.iso.datetime({ offset: true }).optional().describe('Fecha de la compra; sin ella, ahora'),
    notes: optionalText(2000),
    items: z
      .array(
        z.strictObject({
          productId: z.uuid().describe('Producto activo de la organización'),
          quantity: z.int().positive('La cantidad debe ser mayor a 0').max(1_000_000),
          unitCost: money.nonnegative('El costo no puede ser negativo').describe('Costo unitario'),
        }),
      )
      .min(1, 'La compra debe tener al menos un artículo')
      .max(500),
  }),
  'Compra nueva: el número, el estado y los totales los pone el servidor',
);

const cancelRequest = component(
  'CancelPurchaseRequest',
  z.strictObject({
    reason: z
      .string('Escribe el motivo')
      .trim()
      .min(1, 'Escribe el motivo')
      .max(500, 'No puede superar 500 caracteres')
      .describe('Por qué se cancela; queda en las notas de la compra'),
  }),
);

const businessDay = z.iso.date('Usa el formato AAAA-MM-DD');

const paymentRequest = component(
  'RecordSupplierPaymentRequest',
  z.strictObject({
    paymentDate: businessDay
      .optional()
      .describe('Día del pago (AAAA-MM-DD, hora de Colombia); sin él, hoy. No puede ser futuro'),
    amount: money
      .positive('El monto debe ser mayor a 0')
      .multipleOf(0.01, 'El monto admite como mucho dos decimales')
      .describe('Monto en COP; no puede pasar del saldo por pagar, ni del total menos los anticipos si está pendiente'),
    paymentMethodId: z.uuid().describe('Medio de pago activo de la organización; nunca uno de tipo `CREDIT`'),
    notes: optionalText(500),
  }),
  'Pago nuevo a una compra. No pide caja ni turno',
);

const updatePaymentRequest = component(
  'UpdateSupplierPaymentRequest',
  z
    .strictObject({
      paymentDate: businessDay.describe('Día del pago (AAAA-MM-DD, hora de Colombia); no puede ser futuro'),
      amount: money
        .positive('El monto debe ser mayor a 0')
        .multipleOf(0.01, 'El monto admite como mucho dos decimales')
        .describe('Monto en COP; no puede dejar la compra pagada de más'),
      paymentMethodId: z.uuid().describe('Medio de pago activo; nunca uno de tipo `CREDIT`. El pago conserva el suyo aunque ya esté inactivo'),
      notes: optionalText(500),
    })
    .partial()
    .refine(hasChanges, NO_CHANGES_MESSAGE),
  'Lo que cambia de un pago a proveedor; lo que no se envía se queda como está',
);

const paymentResult = component(
  'SupplierPaymentResult',
  z.object({
    payment: supplierPaymentSchema,
    purchase: purchaseSchema.describe('La compra con lo pagado y el saldo nuevos'),
  }),
  'El pago registrado y la compra como quedó',
);

const discountRequest = component(
  'RecordSupplierDiscountRequest',
  z.strictObject({
    amount: money
      .positive('El monto debe ser mayor a 0')
      .multipleOf(0.01, 'El monto admite como mucho dos decimales')
      .describe('Monto en COP; no puede pasar del saldo por pagar'),
    reason: z
      .string('Escribe el motivo de la rebaja')
      .trim()
      .min(1, 'Escribe el motivo de la rebaja')
      .max(500, 'No puede superar 500 caracteres')
      .describe('Por qué el proveedor hizo la rebaja, por ejemplo `2 pares dañados`'),
  }),
  'Rebaja nueva del proveedor sobre una compra recibida o un saldo inicial. El día es hoy en Colombia',
);

const updateDiscountRequest = component(
  'UpdateSupplierDiscountRequest',
  z
    .strictObject({
      amount: money
        .positive('El monto debe ser mayor a 0')
        .multipleOf(0.01, 'El monto admite como mucho dos decimales')
        .describe('Monto en COP; no puede pasar del saldo por pagar más la propia rebaja'),
      reason: z
        .string('Escribe el motivo de la rebaja')
        .trim()
        .min(1, 'Escribe el motivo de la rebaja')
        .max(500, 'No puede superar 500 caracteres'),
    })
    .partial()
    .refine(hasChanges, NO_CHANGES_MESSAGE),
  'Lo que cambia de una rebaja; lo que no se envía se queda como está',
);

const discountResult = component(
  'SupplierDiscountResult',
  z.object({
    discount: supplierDiscountSchema,
    purchase: purchaseSchema.describe('La compra con lo rebajado y el saldo nuevos'),
  }),
  'La rebaja registrada y la compra como quedó',
);

const planRequest = component(
  'SetPaymentPlanRequest',
  z.strictObject({
    frequency: frequencySchema,
    installmentAmount: money
      .positive('El valor de la cuota debe ser mayor a 0')
      .multipleOf(0.01, 'El valor de la cuota admite como mucho dos decimales')
      .nullable()
      .optional()
      .describe('Valor de cada cuota en COP; obligatorio salvo en `ONCE`, que lo ignora. Como mucho 120 cuotas'),
    firstDate: businessDay.describe('Día de la primera cuota (AAAA-MM-DD, Colombia); puede ser pasado'),
  }),
  'Plan de pagos nuevo o que reemplaza al actual; cubre el saldo por pagar de este momento',
);

const receiveRequest = component(
  'ReceivePurchaseRequest',
  z.strictObject({
    payment: z
      .strictObject({
        paymentMethodId: z.uuid().describe('Medio de pago activo de la organización; nunca uno de tipo `CREDIT`'),
        amount: money
          .positive('El monto debe ser mayor a 0')
          .multipleOf(0.01, 'El monto admite como mucho dos decimales')
          .optional()
          .describe('Monto en COP, con fecha de hoy; no puede pasar de lo que falta por pagar (el total menos los anticipos). Sin él, se paga todo lo que falta: «Pagada completa»'),
      })
      .optional()
      .describe('Pago que se registra al recibir, sin caja ni turno. Sin él, la compra queda debiendo lo que falta'),
    plan: planRequest
      .optional()
      .describe('Plan de pagos que cubre lo que queda después del pago. Sin él, la compra queda sin plan'),
  }),
  'Cómo se paga la compra al recibirla; opcional: sin cuerpo, queda debiendo sin plan',
);

const listFilters = z.object({
  kind: kindSchema.optional().describe('Sin él, solo las compras (`PURCHASE`); con `OPENING_BALANCE`, solo los saldos iniciales'),
  status: statusSchema.optional(),
  paymentStatus: z
    .enum(['PAID', 'OWING', 'NO_PAYMENT_DATA'])
    .optional()
    .describe('Solo las recibidas con este estado de pago: `PAID` pagadas, `OWING` con saldo, `NO_PAYMENT_DATA` sin datos de pago'),
  overdue: z
    .enum(['true', 'false'])
    .optional()
    .describe('Con `true`, solo las que tienen alguna cuota vencida; con `false`, solo las que no'),
  supplierId: z.uuid().optional().describe('Solo las de este proveedor'),
  from: businessDay.optional().describe('Desde este día de compra, incluido (AAAA-MM-DD, hora de Colombia)'),
  to: businessDay.optional().describe('Hasta este día de compra, incluido (AAAA-MM-DD, hora de Colombia)'),
});

const listQuery = pageQuerySchema.extend(listFilters.shape);

const openingBalanceAmount = money
  .positive('El monto debe ser mayor a 0')
  .multipleOf(0.01, 'El monto admite como mucho dos decimales');

const openingBalanceRequest = component(
  'CreateOpeningBalanceRequest',
  z.strictObject({
    supplierId: z.uuid().describe('Proveedor de la organización, también uno desactivado'),
    amount: openingBalanceAmount.describe('Lo que se le debía en esa fecha, en COP'),
    date: businessDay.describe('Día de la factura o de la deuda (AAAA-MM-DD, Colombia); no puede ser futuro'),
    notes: optionalText(500),
    plan: planRequest.optional().describe('Plan de pagos opcional; se define en la misma transacción'),
  }),
  'Saldo inicial nuevo: una deuda anterior a POS, sin productos ni stock',
);

const updateOpeningBalanceRequest = component(
  'UpdateOpeningBalanceRequest',
  z
    .strictObject({
      amount: openingBalanceAmount.describe('Monto nuevo; no puede quedar por debajo de lo ya pagado'),
      date: businessDay.describe('Día nuevo (AAAA-MM-DD, Colombia); no puede ser futuro'),
      notes: optionalText(500),
    })
    .partial()
    .refine(hasChanges, NO_CHANGES_MESSAGE),
  'Lo que cambia de un saldo inicial; lo que no se envía se queda como está',
);

const openingBalanceRemoved = component('OpeningBalanceRemoved', z.object({ id: z.string() }), 'El saldo inicial borrado');

const openingBalanceParams = z.object({ id: z.uuid().describe('Identificador del saldo inicial') });

const purchaseParams = z.object({ id: z.uuid().describe('Identificador de la compra') });

const paymentParams = purchaseParams.extend({ paymentId: z.uuid().describe('Identificador del pago') });

const discountParams = purchaseParams.extend({ discountId: z.uuid().describe('Identificador de la rebaja') });

export type ReceiptUrl = (receiptId: string) => string;

export const toPaymentReceipts = (receipts: readonly PaymentReceiptRef[], receiptUrl: ReceiptUrl) =>
  receipts.map((receipt) => ({ id: receipt.id, url: receiptUrl(receipt.id), createdAt: receipt.createdAt.toISOString() }));

const toPayment = (payment: SupplierPaymentView, receiptUrl: ReceiptUrl): z.output<typeof supplierPaymentSchema> => ({
  ...payment,
  createdAt: payment.createdAt.toISOString(),
  receipts: toPaymentReceipts(payment.receipts, receiptUrl),
});

const toDiscount = (discount: SupplierDiscountView): z.output<typeof supplierDiscountSchema> => ({
  ...discount,
  createdAt: discount.createdAt.toISOString(),
});

const kindOf = (purchase: { kind: 'PURCHASE' | 'OPENING_BALANCE'; owedMarkedAt: Date | null; purchaseDate: Date }) => ({
  kind: purchase.kind,
  stillOwed: purchase.owedMarkedAt !== null,
  balanceDate: purchase.kind === 'OPENING_BALANCE' ? businessDayKey(purchase.purchaseDate) : null,
});

const toPurchase = (purchase: PurchaseWithRelations, receiptUrl: ReceiptUrl): z.output<typeof purchaseSchema> => ({
  id: purchase.id,
  purchaseNumber: purchase.purchaseNumber,
  status: purchase.status,
  ...kindOf(purchase),
  total: purchase.total.toNumber(),
  purchaseDate: purchase.purchaseDate.toISOString(),
  receivedDate: purchase.receivedDate?.toISOString() ?? null,
  notes: purchase.notes,
  supplier: {
    id: purchase.supplier.id,
    name: purchase.supplier.name,
    contactName: purchase.supplier.contactName,
    taxId: purchase.supplier.taxId,
    email: purchase.supplier.email,
  },
  items: purchase.purchaseItems.map((item) => ({
    id: item.id,
    productId: item.productId,
    productName: item.product.name,
    quantity: item.quantity,
    unitCost: item.unitPrice.toNumber(),
    subtotal: item.subtotal.toNumber(),
  })),
  ...purchasePayable(purchase),
  payments: purchase.payments.map((payment) => toPayment(toSupplierPaymentView(payment, payment.receipts), receiptUrl)),
  discounts: purchase.discounts.map((discount) => toDiscount(toSupplierDiscountView(discount))),
  createdAt: purchase.createdAt.toISOString(),
  updatedAt: purchase.updatedAt.toISOString(),
});

const toReceived = (purchase: ReceivedPurchase, receiptUrl: ReceiptUrl): z.output<typeof receivedPurchaseSchema> => ({
  ...toPurchase(purchase, receiptUrl),
  belowCost: purchase.belowCost,
});

const payableOf = (purchase: PurchaseListItem) => {
  const { paid, discounted, balance, paymentStatus, overdue } = purchasePayable(purchase);
  return { paid, discounted, balance, paymentStatus, overdue };
};

const toSummary = (purchase: PurchaseListItem): z.output<typeof purchaseSummary> => ({
  id: purchase.id,
  purchaseNumber: purchase.purchaseNumber,
  status: purchase.status,
  ...kindOf(purchase),
  total: purchase.total.toNumber(),
  purchaseDate: purchase.purchaseDate.toISOString(),
  receivedDate: purchase.receivedDate?.toISOString() ?? null,
  supplier: purchase.supplier,
  itemCount: purchase._count.purchaseItems,
  ...payableOf(purchase),
  createdAt: purchase.createdAt.toISOString(),
});

const TAG = 'Compras';
const OWNER = { roles: ['OWNER'] } as const;

export const createPurchaseRoutes = (actors: ActorResolver, receiptUrl: ReceiptUrl) => {
  const purchaseBody = (purchase: PurchaseWithRelations) => toPurchase(purchase, receiptUrl);
  const paymentBody = (payment: SupplierPaymentView) => toPayment(payment, receiptUrl);
  const receivedBody = (purchase: ReceivedPurchase) => toReceived(purchase, receiptUrl);
  return [
  defineRoute({
    method: 'get',
    path: '/purchases',
    operationId: 'listPurchases',
    tag: TAG,
    summary:
      'Compras de la más reciente a la más antigua, con filtros por estado, estado de pago, proveedor y fecha. Cada una trae lo pagado y su saldo por pagar. Solo el propietario',
    access: 'session',
    paginated: true,
    query: listFilters,
    responses: { 200: { description: 'Una página de compras', schema: pageOf('PurchasePage', purchaseSummary) } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { cursor, limit, overdue, ...filters } = validate(listQuery, req.query);
    const page = await listPurchases(
      prisma,
      actor,
      { ...filters, ...(overdue ? { overdue: overdue === 'true' } : {}) },
      { cursor, limit },
    );
    return { status: 200, body: { data: page.data.map(toSummary), pageInfo: { nextCursor: page.nextCursor } } };
  }),
  defineRoute({
    method: 'get',
    path: '/purchases/:id',
    operationId: 'getPurchase',
    tag: TAG,
    summary: 'Una compra con su proveedor y sus productos. Solo el propietario',
    access: 'session',
    params: purchaseParams,
    responses: { 200: { description: 'La compra', schema: purchaseSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { id } = validate(purchaseParams, req.params);
    const purchase = await findPurchase(prisma, actor, id);
    if (!purchase) throw new RuleError('NOT_FOUND', PURCHASE_NOT_FOUND_MESSAGE);
    return { status: 200, body: purchaseBody(purchase) };
  }),
  defineRoute({
    method: 'post',
    path: '/purchases',
    operationId: 'createPurchase',
    tag: TAG,
    summary:
      'Crear una compra pendiente a un proveedor. El número y el total los calcula el servidor; no cambia el stock. Solo el propietario',
    access: 'session',
    body: createRequest,
    idempotent: true,
    responses: { 201: { description: 'La compra creada', schema: purchaseSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const key = idempotencyKeyOf(req);
    const input = validate(createRequest, req.body);
    return runIdempotent(prisma, actor, { key, operation: 'createPurchase', payload: input }, async (tx) => {
      const purchase = await createPurchase(tx, actor, {
        supplierId: input.supplierId,
        purchaseDate: input.purchaseDate ? new Date(input.purchaseDate) : undefined,
        notes: input.notes,
        items: input.items.map((item) => ({ productId: item.productId, quantity: item.quantity, unitPrice: item.unitCost })),
      });
      return { status: 201 as const, body: purchaseBody(purchase) };
    });
  }),
  defineRoute({
    method: 'post',
    path: '/purchases/:id/receive',
    operationId: 'receivePurchase',
    tag: TAG,
    summary:
      'Recibir una compra pendiente: cada producto suma su cantidad al stock como una Entrada. En el mismo paso, y en la misma transacción, puede registrar el pago de lo que falta (el total menos los anticipos) y un plan de pagos que cubra lo que quede: si algo falla no queda nada. Sin cuerpo, la compra queda debiendo lo que falte, sin plan; si los anticipos cubren el total, queda pagada. El costo de cada producto pasa a su promedio ponderado y la respuesta lista los que quedaron con Precio bajo el costo. 422 con un pago mayor que lo que falta, un medio de pago inactivo o de tipo crédito, o un plan inválido; 409 si no está pendiente o con un plan sobre una compra ya pagada. Solo el propietario',
    access: 'session',
    params: purchaseParams,
    body: receiveRequest,
    bodyOptional: true,
    idempotent: true,
    problems: [409],
    responses: { 200: { description: 'La compra recibida', schema: receivedPurchaseSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const key = idempotencyKeyOf(req);
    const { id } = validate(purchaseParams, req.params);
    const terms = validate(receiveRequest, req.body ?? {});
    return runIdempotent(prisma, actor, { key, operation: 'receivePurchase', payload: { id, ...terms } }, async (tx) => ({
      status: 200 as const,
      body: receivedBody(await receivePurchase(tx, actor, id, terms)),
    }));
  }),
  defineRoute({
    method: 'post',
    path: '/purchases/:id/cancel',
    operationId: 'cancelPurchase',
    tag: TAG,
    summary:
      'Cancelar una compra pendiente con su motivo. 409 si ya está cancelada o si fue recibida: para deshacer una recibida se registra una Salida o un Ajuste de stock. Solo el propietario',
    access: 'session',
    params: purchaseParams,
    body: cancelRequest,
    problems: [409],
    responses: { 200: { description: 'La compra cancelada', schema: purchaseSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { id } = validate(purchaseParams, req.params);
    const { reason } = validate(cancelRequest, req.body);
    const purchase = await prisma.$transaction((tx) => cancelPurchase(tx, actor, id, reason));
    return { status: 200, body: purchaseBody(purchase) };
  }),
  defineRoute({
    method: 'post',
    path: '/purchases/:id/payments',
    operationId: 'recordPurchasePayment',
    tag: TAG,
    summary:
      'Registrar un pago a una compra: a una recibida, por todo su saldo por pagar o una parte; a una pendiente, como anticipo que el saldo descuenta al recibirla. No pasa por la caja ni pide turno abierto, aunque el proveedor esté desactivado; queda en la Bitácora. 422 con monto de cero o menos o mayor que el saldo (o que el total menos los anticipos), fecha futura o medio de pago inactivo o de tipo crédito; 409 si la compra está cancelada o no tiene datos de pago. Solo el propietario',
    access: 'session',
    params: purchaseParams,
    body: paymentRequest,
    idempotent: true,
    problems: [409],
    responses: { 201: { description: 'El pago y la compra con su saldo nuevo', schema: paymentResult } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const key = idempotencyKeyOf(req);
    const { id } = validate(purchaseParams, req.params);
    const input = validate(paymentRequest, req.body);
    return runIdempotent(
      prisma,
      actor,
      { key, operation: 'recordPurchasePayment', payload: { id, ...input } },
      async (tx) => {
        const payment = await recordPurchasePayment(tx, actor, id, input);
        const purchase = await findPurchase(tx, actor, id);
        if (!purchase) throw new RuleError('NOT_FOUND', PURCHASE_NOT_FOUND_MESSAGE);
        return { status: 201 as const, body: { payment: paymentBody(payment), purchase: purchaseBody(purchase) } };
      },
    );
  }),
  defineRoute({
    method: 'patch',
    path: '/purchases/:id/payments/:paymentId',
    operationId: 'updatePurchasePayment',
    tag: TAG,
    summary:
      'Corregir un pago a proveedor: monto, fecha, medio de pago o nota. Las mismas reglas de registrar, pero solo para lo que cambia: un pago conserva su medio aunque ya esté inactivo. El monto nuevo no puede dejar la compra pagada de más (422). El saldo de la compra cambia de inmediato. Queda en la Bitácora solo lo que cambió; una edición sin cambios no deja registro. Sin Idempotency-Key: repetirlo deja lo mismo. 404 si el pago fue borrado, no es de esa compra o es de otra organización. Solo el propietario',
    access: 'session',
    params: paymentParams,
    body: updatePaymentRequest,
    responses: { 200: { description: 'El pago y la compra con su saldo nuevo', schema: paymentResult } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { id, paymentId } = validate(paymentParams, req.params);
    const changes = validate(updatePaymentRequest, req.body);
    const body = await prisma.$transaction(async (tx) => {
      const payment = await updatePurchasePayment(tx, actor, id, paymentId, changes);
      const purchase = await findPurchase(tx, actor, id);
      if (!purchase) throw new RuleError('NOT_FOUND', PURCHASE_NOT_FOUND_MESSAGE);
      return { payment: paymentBody(payment), purchase: purchaseBody(purchase) };
    });
    return { status: 200, body };
  }),
  defineRoute({
    method: 'delete',
    path: '/purchases/:id/payments/:paymentId',
    operationId: 'deletePurchasePayment',
    tag: TAG,
    summary:
      'Borrar un pago a proveedor: borrado lógico, deja de contar y el saldo de la compra vuelve de inmediato. Con sus anticipos borrados, una compra pendiente ya se puede cancelar. Queda en la Bitácora cómo estaba el pago. Sin Idempotency-Key: repetirlo responde 404 sin tocar nada. 404 si el pago ya fue borrado, no es de esa compra o es de otra organización. Solo el propietario',
    access: 'session',
    params: paymentParams,
    responses: { 200: { description: 'La compra con su saldo nuevo', schema: purchaseSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { id, paymentId } = validate(paymentParams, req.params);
    const purchase = await prisma.$transaction(async (tx) => {
      await deletePurchasePayment(tx, actor, id, paymentId);
      const found = await findPurchase(tx, actor, id);
      if (!found) throw new RuleError('NOT_FOUND', PURCHASE_NOT_FOUND_MESSAGE);
      return found;
    });
    return { status: 200, body: purchaseBody(purchase) };
  }),
  defineRoute({
    method: 'post',
    path: '/purchases/:id/discounts',
    operationId: 'recordPurchaseDiscount',
    tag: TAG,
    summary:
      'Registrar una rebaja del proveedor sobre una compra recibida o un saldo inicial: un monto y su motivo, por ejemplo 280.000 por 2 pares dañados. Baja el saldo por pagar, pero no es un pago: no cambia el stock, el costo promedio, la caja, el turno ni los reportes de dinero; los productos que se devuelven se sacan con una Salida. Si la compra tiene plan, cambian las últimas cuotas. El día es hoy en Colombia. Queda en la Bitácora. 422 con monto de cero o menos, mayor que el saldo por pagar o con más de dos decimales, o sin motivo; 409 si la compra está pendiente, cancelada o no tiene datos de pago. Solo el propietario',
    access: 'session',
    params: purchaseParams,
    body: discountRequest,
    idempotent: true,
    problems: [409],
    responses: { 201: { description: 'La rebaja y la compra con su saldo nuevo', schema: discountResult } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const key = idempotencyKeyOf(req);
    const { id } = validate(purchaseParams, req.params);
    const input = validate(discountRequest, req.body);
    return runIdempotent(
      prisma,
      actor,
      { key, operation: 'recordPurchaseDiscount', payload: { id, ...input } },
      async (tx) => {
        const discount = await recordPurchaseDiscount(tx, actor, id, input);
        const purchase = await findPurchase(tx, actor, id);
        if (!purchase) throw new RuleError('NOT_FOUND', PURCHASE_NOT_FOUND_MESSAGE);
        return { status: 201 as const, body: { discount: toDiscount(discount), purchase: purchaseBody(purchase) } };
      },
    );
  }),
  defineRoute({
    method: 'patch',
    path: '/purchases/:id/discounts/:discountId',
    operationId: 'updatePurchaseDiscount',
    tag: TAG,
    summary:
      'Corregir una rebaja: monto o motivo. El monto nuevo llega hasta el saldo por pagar más la propia rebaja (422 si pasa). El saldo y las cuotas cambian de inmediato. Queda en la Bitácora solo lo que cambió; una edición sin cambios no deja registro. Sin Idempotency-Key: repetirlo deja lo mismo. 404 si la rebaja fue borrada, no es de esa compra o es de otra organización. Solo el propietario',
    access: 'session',
    params: discountParams,
    body: updateDiscountRequest,
    problems: [409],
    responses: { 200: { description: 'La rebaja y la compra con su saldo nuevo', schema: discountResult } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { id, discountId } = validate(discountParams, req.params);
    const changes = validate(updateDiscountRequest, req.body);
    const body = await prisma.$transaction(async (tx) => {
      const discount = await updatePurchaseDiscount(tx, actor, id, discountId, changes);
      const purchase = await findPurchase(tx, actor, id);
      if (!purchase) throw new RuleError('NOT_FOUND', PURCHASE_NOT_FOUND_MESSAGE);
      return { discount: toDiscount(discount), purchase: purchaseBody(purchase) };
    });
    return { status: 200, body };
  }),
  defineRoute({
    method: 'delete',
    path: '/purchases/:id/discounts/:discountId',
    operationId: 'deletePurchaseDiscount',
    tag: TAG,
    summary:
      'Borrar una rebaja: borrado lógico, deja de contar y el saldo de la compra vuelve de inmediato, con sus cuotas. Queda en la Bitácora cómo estaba. Sin Idempotency-Key: repetirlo responde 404 sin tocar nada. 404 si la rebaja ya fue borrada, no es de esa compra o es de otra organización. Solo el propietario',
    access: 'session',
    params: discountParams,
    responses: { 200: { description: 'La compra con su saldo nuevo', schema: purchaseSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { id, discountId } = validate(discountParams, req.params);
    const purchase = await prisma.$transaction(async (tx) => {
      await deletePurchaseDiscount(tx, actor, id, discountId);
      const found = await findPurchase(tx, actor, id);
      if (!found) throw new RuleError('NOT_FOUND', PURCHASE_NOT_FOUND_MESSAGE);
      return found;
    });
    return { status: 200, body: purchaseBody(purchase) };
  }),
  defineRoute({
    method: 'post',
    path: '/purchases/:id/payment-plan',
    operationId: 'setPurchasePaymentPlan',
    tag: TAG,
    summary:
      'Definir o cambiar el plan de pagos de una compra recibida: valor de la cuota, frecuencia y primera fecha. Solo se guarda la regla; las cuotas cubren el saldo por pagar de este momento y la última es lo que reste. Queda en la Bitácora. 422 sin valor de cuota (salvo una sola vez), con fecha inválida o con más de 120 cuotas; 409 si la compra está pendiente, cancelada, pagada o sin datos de pago. Sin `Idempotency-Key`: repetirlo deja el mismo plan. Solo el propietario',
    access: 'session',
    params: purchaseParams,
    body: planRequest,
    problems: [409],
    responses: { 200: { description: 'La compra con su plan y sus cuotas', schema: purchaseSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { id } = validate(purchaseParams, req.params);
    const input = validate(planRequest, req.body);
    const purchase = await prisma.$transaction(async (tx) => {
      await setPurchasePaymentPlan(tx, actor, id, input);
      return findPurchase(tx, actor, id);
    });
    if (!purchase) throw new RuleError('NOT_FOUND', PURCHASE_NOT_FOUND_MESSAGE);
    return { status: 200, body: purchaseBody(purchase) };
  }),
  defineRoute({
    method: 'delete',
    path: '/purchases/:id/payment-plan',
    operationId: 'removePurchasePaymentPlan',
    tag: TAG,
    summary:
      'Quitar el plan de pagos de una compra: el saldo sigue sumando a lo que se debe, pero nunca sale vencido. Queda en la Bitácora; sin plan no cambia nada. Solo el propietario',
    access: 'session',
    params: purchaseParams,
    responses: { 200: { description: 'La compra sin plan', schema: purchaseSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { id } = validate(purchaseParams, req.params);
    const purchase = await prisma.$transaction(async (tx) => {
      await removePurchasePaymentPlan(tx, actor, id);
      return findPurchase(tx, actor, id);
    });
    if (!purchase) throw new RuleError('NOT_FOUND', PURCHASE_NOT_FOUND_MESSAGE);
    return { status: 200, body: purchaseBody(purchase) };
  }),
  defineRoute({
    method: 'post',
    path: '/opening-balances',
    operationId: 'createOpeningBalance',
    tag: TAG,
    summary:
      'Anotar un saldo inicial: lo que ya se le debía a un proveedor por mercancía que no está en POS, con monto, fecha, nota y plan opcional. No mueve el stock ni el costo promedio; se paga, se planea y se consulta igual que una compra recibida (`/purchases/{id}`). 422 con monto de cero o menos, fecha futura o proveedor que no existe. Queda en la Bitácora. Solo el propietario',
    access: 'session',
    body: openingBalanceRequest,
    idempotent: true,
    responses: { 201: { description: 'El saldo inicial, con su saldo por pagar', schema: purchaseSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const key = idempotencyKeyOf(req);
    const input = validate(openingBalanceRequest, req.body);
    return runIdempotent(prisma, actor, { key, operation: 'createOpeningBalance', payload: input }, async (tx) => {
      const id = await createOpeningBalance(tx, actor, input);
      const purchase = await findPurchase(tx, actor, id);
      if (!purchase) throw new RuleError('NOT_FOUND', PURCHASE_NOT_FOUND_MESSAGE);
      return { status: 201 as const, body: purchaseBody(purchase) };
    });
  }),
  defineRoute({
    method: 'patch',
    path: '/opening-balances/:id',
    operationId: 'updateOpeningBalance',
    tag: TAG,
    summary:
      'Corregir un saldo inicial: monto, fecha o nota. El monto no puede quedar por debajo de lo ya pagado (422) y la fecha no puede ser futura. Queda en la Bitácora solo lo que cambió. Sin `Idempotency-Key`: repetirlo deja lo mismo. 404 si no es un saldo inicial de la organización. Solo el propietario',
    access: 'session',
    params: openingBalanceParams,
    body: updateOpeningBalanceRequest,
    responses: { 200: { description: 'El saldo inicial como quedó', schema: purchaseSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { id } = validate(openingBalanceParams, req.params);
    const changes = validate(updateOpeningBalanceRequest, req.body);
    const purchase = await prisma.$transaction(async (tx) => {
      await updateOpeningBalance(tx, actor, id, changes);
      return findPurchase(tx, actor, id);
    });
    if (!purchase) throw new RuleError('NOT_FOUND', PURCHASE_NOT_FOUND_MESSAGE);
    return { status: 200, body: purchaseBody(purchase) };
  }),
  defineRoute({
    method: 'delete',
    path: '/opening-balances/:id',
    operationId: 'deleteOpeningBalance',
    tag: TAG,
    summary:
      'Borrar un saldo inicial sin pagos: borrado lógico, deja de sumar a lo que se debe. 409 si tiene pagos. Queda en la Bitácora cómo estaba. Sin `Idempotency-Key`: repetirlo responde 404. Solo el propietario',
    access: 'session',
    params: openingBalanceParams,
    problems: [409],
    responses: { 200: { description: 'El saldo inicial borrado', schema: openingBalanceRemoved } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { id } = validate(openingBalanceParams, req.params);
    await prisma.$transaction((tx) => deleteOpeningBalance(tx, actor, id));
    return { status: 200, body: { id } };
  }),
  defineRoute({
    method: 'post',
    path: '/purchases/:id/still-owed',
    operationId: 'markPurchaseStillOwed',
    tag: TAG,
    summary:
      'Todavía la debo: una compra recibida Sin datos de pago pasa a sumar su total a lo que se debe y desde ahí admite pagos con su fecha real y un plan. 409 si no está recibida o ya lleva sus pagos. Queda en la Bitácora. Sin `Idempotency-Key`. Solo el propietario',
    access: 'session',
    params: purchaseParams,
    problems: [409],
    responses: { 200: { description: 'La compra con su saldo por pagar', schema: purchaseSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { id } = validate(purchaseParams, req.params);
    const purchase = await prisma.$transaction(async (tx) => {
      await markPurchaseStillOwed(tx, actor, id);
      return findPurchase(tx, actor, id);
    });
    if (!purchase) throw new RuleError('NOT_FOUND', PURCHASE_NOT_FOUND_MESSAGE);
    return { status: 200, body: purchaseBody(purchase) };
  }),
  defineRoute({
    method: 'delete',
    path: '/purchases/:id/still-owed',
    operationId: 'undoPurchaseStillOwed',
    tag: TAG,
    summary:
      'Ya no la debo: deshace Todavía la debo y la compra vuelve a Sin datos de pago, sin plan. 409 si no estaba marcada o si tiene pagos. Queda en la Bitácora. Solo el propietario',
    access: 'session',
    params: purchaseParams,
    problems: [409],
    responses: { 200: { description: 'La compra otra vez sin datos de pago', schema: purchaseSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { id } = validate(purchaseParams, req.params);
    const purchase = await prisma.$transaction(async (tx) => {
      await undoPurchaseStillOwed(tx, actor, id);
      return findPurchase(tx, actor, id);
    });
    if (!purchase) throw new RuleError('NOT_FOUND', PURCHASE_NOT_FOUND_MESSAGE);
    return { status: 200, body: purchaseBody(purchase) };
  }),
];
};
