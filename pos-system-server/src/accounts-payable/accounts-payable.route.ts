import { fromNodeHeaders } from 'better-auth/node';
import { z } from 'zod';
import type { ActorResolver } from '@pos/core/actor';
import {
  getAccountsPayableSummary,
  getSupplierAccount,
  listSuppliersWithBalance,
  type SupplierAccount,
} from '@pos/core/accounts-payable';
import type { SupplierBalance } from '@pos/core/payable-figures';
import { prisma } from '@pos/core/db';
import { runIdempotent } from '@pos/core/idempotency';
import {
  previewSupplierPayment,
  recordSupplierPayment,
  type AllocationPreviewLine,
  type PaymentAllocationPreview,
  type RecordedSplitPayment,
} from '@pos/core/supplier-payment-allocation';
import { defineRoute } from '../contract/route.js';
import { component, pageOf, pageQuerySchema } from '../contract/schemas.js';
import { kindSchema, paymentStatusSchema, planSchema } from '../purchases/purchases.route.js';
import { idempotencyKeyOf } from '../shared/infra/http/idempotency.js';
import { validate } from '../shared/infra/http/validate.js';
import { money, optionalText } from '../sales/sales.route.js';

const dueSchema = component(
  'AccountsPayableNext',
  z.object({
    dueDate: z.iso.date().describe('Día de la cuota (AAAA-MM-DD, Colombia)'),
    amount: z.number().describe('Lo que falta de esa cuota; si dos compras vencen el mismo día, la suma'),
  }),
  'La próxima cuota por venir',
);

const summarySchema = component(
  'AccountsPayableSummary',
  z.object({
    total: z
      .number()
      .describe('Suma de los saldos por pagar de todos los proveedores, también los desactivados. No incluye compras pendientes ni sin datos de pago'),
    overdue: z.number().describe('Lo vencido: la parte sin cubrir de las cuotas cuyo día ya terminó en Colombia'),
    overdueSuppliers: z.int().describe('Cuántos proveedores tienen algo vencido'),
    suppliers: z.int().describe('Cuántos proveedores tienen saldo'),
    upcoming: z.object({
      amount: z.number().describe('Lo que vence entre `from` y `to`, sin lo vencido'),
      count: z.int().describe('Cuántas cuotas suman ese monto'),
      from: z.iso.date().describe('Hoy en Colombia (AAAA-MM-DD)'),
      to: z.iso.date().describe('Siete días después de hoy, incluido'),
    }),
  }),
  'Cuentas por pagar de la organización: lo que se les debe a los proveedores. Solo el propietario',
);

const supplierBalanceSchema = component(
  'SupplierBalance',
  z.object({
    supplier: z.object({
      id: z.string(),
      name: z.string(),
      taxId: z.string().nullable().describe('NIT'),
      isActive: z.boolean().describe('Un proveedor desactivado sigue sumando y se le sigue pagando'),
    }),
    balance: z.number().describe('Suma de los saldos por pagar de sus compras y saldos iniciales'),
    overdue: z.number().describe('Lo que tiene vencido'),
    next: dueSchema.nullable().describe('Su próxima cuota por venir, o `null` si no tiene plan o solo tiene cuotas vencidas'),
  }),
  'Un proveedor con saldo por pagar',
);

const debtLine = component(
  'SupplierDebtLine',
  z.object({
    id: z.string().describe('Id de la compra o del saldo inicial'),
    purchaseNumber: z.string(),
    kind: kindSchema,
    stillOwed: z.boolean().describe('Compra marcada con Todavía la debo'),
    balanceDate: z.iso.date().nullable().describe('Día del saldo inicial; `null` en una compra'),
    notes: z.string().nullable(),
    purchaseDate: z.iso.datetime(),
    total: z.number(),
    paid: z.number().describe('Suma de sus pagos'),
    discounted: z.number().describe('Suma de sus rebajas del proveedor: bajan el saldo, pero no son pagos'),
    balance: z.number().describe('Saldo por pagar, mayor que 0'),
    overdue: z.number(),
    plan: planSchema.nullable(),
    nextInstallment: dueSchema.nullable(),
  }),
  'Compra recibida o saldo inicial con saldo por pagar',
);

const otherLine = component(
  'SupplierOtherLine',
  z.object({
    id: z.string(),
    purchaseNumber: z.string(),
    kind: kindSchema,
    stillOwed: z.boolean(),
    balanceDate: z.iso.date().nullable(),
    notes: z.string().nullable(),
    status: z.enum(['PENDING', 'RECEIVED', 'CANCELLED']),
    paymentStatus: paymentStatusSchema,
    purchaseDate: z.iso.datetime(),
    total: z.number(),
    paid: z.number().describe('Los anticipos, si está pendiente'),
  }),
  'Compra que no suma a lo que se debe: pendiente, pagada o sin datos de pago',
);

const paymentLine = component(
  'SupplierPaymentLine',
  z.object({
    id: z.string(),
    purchaseId: z.string(),
    purchaseNumber: z.string(),
    kind: kindSchema,
    balanceDate: z.iso.date().nullable(),
    advance: z.boolean().describe('Anticipo sobre una compra pendiente'),
    split: z.boolean().describe('Parte de un pago repartido entre varias compras del proveedor; se edita o se borra por separado'),
    paymentDate: z.iso.date(),
    amount: z.number(),
    paymentMethod: z.object({ id: z.string(), name: z.string() }),
    notes: z.string().nullable(),
  }),
  'Pago a proveedor con la compra o el saldo inicial a que va',
);

const discountLine = component(
  'SupplierDiscountLine',
  z.object({
    id: z.string(),
    purchaseId: z.string(),
    purchaseNumber: z.string(),
    kind: kindSchema,
    balanceDate: z.iso.date().nullable(),
    discountDate: z.iso.date(),
    amount: z.number(),
    reason: z.string(),
  }),
  'Rebaja del proveedor con la compra o el saldo inicial a que va',
);

const supplierAccountSchema = component(
  'SupplierAccount',
  z.object({
    supplier: z.object({
      id: z.string(),
      name: z.string(),
      contactName: z.string().nullable(),
      taxId: z.string().nullable(),
      isActive: z.boolean(),
    }),
    balance: z.number(),
    overdue: z.number(),
    next: dueSchema.nullable(),
    debts: z.array(debtLine).describe('Lo que se le debe, primero lo que tiene algo vencido'),
    others: z.array(otherLine).describe('Sus otras compras, que no suman: las 100 más recientes'),
    payments: z.array(paymentLine).describe('Sus pagos, el más reciente primero: los 100 más recientes'),
    discounts: z.array(discountLine).describe('Sus rebajas, la más reciente primero: las 100 más recientes'),
  }),
  'Ficha de un proveedor: su saldo, lo que se le debe, sus otras compras y sus pagos',
);

const positiveAmount = money
  .positive('El monto debe ser mayor a 0')
  .multipleOf(0.01, 'El monto admite como mucho dos decimales');

const allocationLine = component(
  'PaymentAllocationLine',
  z.object({
    purchaseId: z.string().describe('Id de la compra o del saldo inicial'),
    purchaseNumber: z.string(),
    kind: kindSchema,
    balanceDate: z.iso.date().nullable().describe('Día del saldo inicial; `null` en una compra'),
    purchaseDate: z.iso.datetime(),
    amount: z.number().describe('Lo que se le paga'),
    remaining: z.number().describe('Lo que queda debiendo después del pago'),
    plan: z.boolean().describe('Tiene plan de pagos'),
    installmentsCovered: z
      .int()
      .describe('Cuotas que este pago deja pagadas. Un pago con fecha anterior a la primera cuota no cubre ninguna: baja la deuda y recorta las últimas'),
    installmentsPending: z.int().describe('Cuotas sin pagar antes del pago'),
    installmentsPaid: z.int().describe('Cuotas que ya estaban pagadas'),
    installmentsLeft: z.int().describe('Cuotas que quedan sin pagar después del pago, calculadas con su fecha'),
  }),
  'Lo que va a una compra o saldo inicial en un pago repartido',
);

const allocationSchema = component(
  'PaymentAllocation',
  z.object({
    supplierId: z.string(),
    amount: z.number().describe('El monto del pago'),
    paymentDate: z.iso.date().describe('Día del pago con que se calcularon las cuotas (AAAA-MM-DD, Colombia)'),
    balance: z.number().describe('Saldo por pagar del proveedor antes del pago'),
    lines: z
      .array(allocationLine)
      .describe('En el orden del reparto: primero la cuota sin pagar más vieja; lo que no tiene plan va al final, por fecha. Solo las que reciben algo'),
  }),
  'Cómo se reparte un pago entre lo que se le debe al proveedor',
);

const allocationQuery = z.object({
  amount: z.coerce
    .number()
    .positive('El monto debe ser mayor a 0')
    .max(9_999_999_999.99, 'El monto es demasiado grande')
    .multipleOf(0.01, 'El monto admite como mucho dos decimales')
    .describe('Monto del pago en COP; no puede pasar del saldo del proveedor'),
  paymentDate: z.iso
    .date('Usa el formato AAAA-MM-DD')
    .optional()
    .describe('Día del pago (AAAA-MM-DD, Colombia); sin él, hoy. Decide qué cuotas cubre: uno anterior a la primera cuota recorta las últimas. No puede ser futuro'),
});

const splitPaymentRequest = component(
  'RecordSplitSupplierPaymentRequest',
  z.strictObject({
    paymentDate: z.iso
      .date('Usa el formato AAAA-MM-DD')
      .optional()
      .describe('Día del pago (AAAA-MM-DD, hora de Colombia); sin él, hoy. No puede ser futuro'),
    amount: positiveAmount.describe('Monto en COP; no puede pasar del saldo del proveedor'),
    paymentMethodId: z.uuid().describe('Medio de pago activo de la organización; nunca uno de tipo `CREDIT`'),
    notes: optionalText(500).describe('Va en cada uno de los pagos'),
    allocation: z
      .array(z.strictObject({ purchaseId: z.uuid(), amount: positiveAmount }))
      .min(1, 'Envía el reparto que viste')
      .max(500)
      .describe('El reparto de la vista previa (`lines`, en su orden): la API lo vuelve a calcular y, si cambió, no guarda nada (409)'),
  }),
  'Pago a un proveedor que POS reparte entre sus compras y saldos iniciales. No pide caja ni turno',
);

const splitPaymentResult = component(
  'SplitSupplierPayment',
  z.object({
    allocationId: z.string().nullable().describe('Une los pagos de este reparto; `null` si fue a una sola compra o saldo inicial'),
    supplierId: z.string(),
    amount: z.number(),
    balance: z.number().describe('Saldo por pagar del proveedor después del pago'),
    payments: z
      .array(
        z.object({
          id: z.string(),
          purchaseId: z.string(),
          purchaseNumber: z.string(),
          kind: kindSchema,
          balanceDate: z.iso.date().nullable(),
          paymentDate: z.iso.date(),
          amount: z.number(),
          paymentMethod: z.object({
            id: z.string(),
            name: z.string(),
            type: z.enum(['CASH', 'CARD', 'TRANSFER', 'CREDIT', 'CHECK', 'OTHER']),
          }),
          notes: z.string().nullable(),
          createdBy: z.object({ id: z.string(), name: z.string() }),
          createdAt: z.iso.datetime(),
        }),
      )
      .describe('Un pago en cada compra o saldo inicial, en el orden del reparto'),
  }),
  'El pago repartido: un pago por cada compra o saldo inicial',
);

const toLine = (line: AllocationPreviewLine): z.output<typeof allocationLine> => ({
  ...line,
  purchaseDate: line.purchaseDate.toISOString(),
});

const toAllocation = (preview: PaymentAllocationPreview): z.output<typeof allocationSchema> => ({
  ...preview,
  lines: preview.lines.map(toLine),
});

const toSplit = (result: RecordedSplitPayment): z.output<typeof splitPaymentResult> => ({
  ...result,
  payments: result.payments.map(({ receipts: _receipts, ...payment }) => ({ ...payment, createdAt: payment.createdAt.toISOString() })),
});

const supplierParams = z.object({ id: z.uuid().describe('Identificador del proveedor') });

const toBalance = (row: SupplierBalance): z.output<typeof supplierBalanceSchema> => row;

const toAccount = (account: SupplierAccount): z.output<typeof supplierAccountSchema> => ({
  ...account,
  debts: account.debts.map((debt) => ({ ...debt, purchaseDate: debt.purchaseDate.toISOString() })),
  others: account.others.map((other) => ({ ...other, purchaseDate: other.purchaseDate.toISOString() })),
});

const TAG = 'Cuentas por pagar';
const OWNER = { roles: ['OWNER'] } as const;

export const createAccountsPayableRoutes = (actors: ActorResolver) => [
  defineRoute({
    method: 'get',
    path: '/accounts-payable',
    operationId: 'getAccountsPayable',
    tag: TAG,
    summary: 'Total por pagar, lo vencido y lo que vence en los próximos 7 días. Solo el propietario',
    access: 'session',
    responses: { 200: { description: 'El resumen', schema: summarySchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    return { status: 200, body: await getAccountsPayableSummary(prisma, actor) };
  }),
  defineRoute({
    method: 'get',
    path: '/accounts-payable/suppliers',
    operationId: 'listAccountsPayableSuppliers',
    tag: TAG,
    summary: 'Proveedores con saldo por pagar: primero los que tienen algo vencido, luego por saldo. Solo el propietario',
    access: 'session',
    paginated: true,
    responses: { 200: { description: 'Una página de proveedores', schema: pageOf('SupplierBalancePage', supplierBalanceSchema) } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { cursor, limit } = validate(pageQuerySchema, req.query);
    const page = await listSuppliersWithBalance(prisma, actor, { cursor, limit });
    return { status: 200, body: { data: page.data.map(toBalance), pageInfo: { nextCursor: page.nextCursor } } };
  }),
  defineRoute({
    method: 'get',
    path: '/suppliers/:id/accounts-payable',
    operationId: 'getSupplierAccount',
    tag: TAG,
    summary: 'Ficha de un proveedor con su saldo: lo que se le debe, sus otras compras y sus pagos. Solo el propietario',
    access: 'session',
    params: supplierParams,
    responses: { 200: { description: 'La ficha', schema: supplierAccountSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { id } = validate(supplierParams, req.params);
    return { status: 200, body: toAccount(await getSupplierAccount(prisma, actor, id)) };
  }),
  defineRoute({
    method: 'get',
    path: '/suppliers/:id/payment-allocation',
    operationId: 'previewSupplierPayment',
    tag: TAG,
    summary:
      'Vista previa de un pago repartido: cómo se repartiría un monto entre las compras recibidas y los saldos iniciales que se le deben al proveedor. Primero la cuota sin pagar más vieja, de cualquier compra; lo que no tiene plan va al final, de la más vieja a la más nueva. No guarda nada. 422 si el monto pasa del saldo del proveedor o no se le debe nada. Solo el propietario',
    access: 'session',
    params: supplierParams,
    query: allocationQuery,
    responses: { 200: { description: 'El reparto', schema: allocationSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { id } = validate(supplierParams, req.params);
    const { amount, paymentDate } = validate(allocationQuery, req.query);
    return { status: 200, body: toAllocation(await previewSupplierPayment(prisma, actor, id, amount, paymentDate)) };
  }),
  defineRoute({
    method: 'post',
    path: '/suppliers/:id/payments',
    operationId: 'recordSplitSupplierPayment',
    tag: TAG,
    summary:
      'Registrar un pago a un proveedor y repartirlo entre lo que se le debe: queda un pago en cada compra o saldo inicial, todos en una transacción y cada uno en la Bitácora; después cada pago se edita o se borra por separado. Bloquea por id las compras recibidas del proveedor y vuelve a calcular el reparto. 422 si el monto pasa del saldo del proveedor o no se le debe nada; si no, y el reparto no es el que se envió (por ejemplo, otro pago entró mientras tanto), responde 409 sin guardar nada y hay que pedir la vista previa otra vez. No pasa por la caja ni pide turno, aunque el proveedor esté desactivado. También 422 si el reparto no suma el monto, la fecha es futura o el medio de pago está inactivo o es de tipo crédito. Solo el propietario',
    access: 'session',
    params: supplierParams,
    body: splitPaymentRequest,
    idempotent: true,
    problems: [409],
    responses: { 201: { description: 'Los pagos y el saldo nuevo del proveedor', schema: splitPaymentResult } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const key = idempotencyKeyOf(req);
    const { id } = validate(supplierParams, req.params);
    const input = validate(splitPaymentRequest, req.body);
    return runIdempotent(prisma, actor, { key, operation: 'recordSplitSupplierPayment', payload: { id, ...input } }, async (tx) => ({
      status: 201 as const,
      body: toSplit(await recordSupplierPayment(tx, actor, id, input)),
    }));
  }),
];
