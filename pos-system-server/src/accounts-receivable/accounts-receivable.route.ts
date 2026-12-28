import { fromNodeHeaders } from 'better-auth/node';
import { z } from 'zod';
import type { ActorResolver } from '@pos/core/actor';
import { getAccountsReceivable } from '@pos/core/accounts-receivable';
import { getWrittenOffReceivables, type WrittenOffRow } from '@pos/core/written-off-receivables';
import { receivableName } from '@pos/core/receivable-figures';
import { ACCOUNT_PAYMENTS_LIMIT, getCustomerAccount, type CustomerAccount } from '@pos/core/customer-account';
import { getCollectionMessage, recordCollectionOpened } from '@pos/core/collection-contacts';
import {
  previewCustomerPayment,
  recordCustomerPayment,
  type CustomerPaymentPreview,
  type RecordedSplitAbono,
} from '@pos/core/customer-payment-allocation';
import {
  createCustomerOpeningBalance,
  deleteCustomerOpeningBalance,
  getCustomerOpeningBalance,
  updateCustomerOpeningBalance,
  type CustomerOpeningBalanceDetail,
} from '@pos/core/customer-opening-balances';
import { prisma } from '@pos/core/db';
import { runIdempotent } from '@pos/core/idempotency';
import {
  addOpeningBalancePayment,
  deleteOpeningBalancePayment,
  updateOpeningBalancePayment,
} from '@pos/core/opening-balance-payments';
import { defineRoute } from '../contract/route.js';
import { component } from '../contract/schemas.js';
import { hasChanges, nameField, NO_CHANGES_MESSAGE, optionalField } from '../shared/infra/http/fields.js';
import { idempotencyKeyOf } from '../shared/infra/http/idempotency.js';
import { validate } from '../shared/infra/http/validate.js';
import { money, optionalText, recoveredField, toWriteOff, writeOffRequest, writeOffSchema } from '../sales/sales.route.js';
import { undoOpeningBalanceWriteOff, writeOffOpeningBalance } from '@pos/core/receivable-write-offs';

const receivableQuery = z.object({
  storeId: z
    .uuid()
    .optional()
    .describe('Solo lo de esa tienda (propietario). Al administrador se le ignora: siempre recibe lo de su tienda'),
  search: z
    .string()
    .trim()
    .max(100)
    .optional()
    .describe('Busca el cliente por nombre, documento o teléfono, sin distinguir mayúsculas ni tildes; los números se comparan sin espacios ni signos. Solo filtra las filas: el resumen no cambia'),
});

const summarySchema = component(
  'AccountsReceivableSummary',
  z.object({
    total: z
      .number()
      .describe('Suma de los saldos por cobrar de las ventas a crédito y de los saldos iniciales, también de clientes desactivados y de ventas sin cliente'),
    overdue: z
      .number()
      .describe(
        'Lo vencido: el saldo de las ventas y de los saldos iniciales cuyo vencimiento ya pasó en Colombia. Es el total de Ventas filtrada por Vencida más los saldos iniciales vencidos',
      ),
    customers: z.int().describe('Cuántas filas tienen saldo, contando «Sin cliente»'),
    overdueCustomers: z.int().describe('Cuántas filas tienen algo vencido, contando «Sin cliente»'),
    withoutCustomer: z
      .object({ balance: z.number(), overdue: z.number() })
      .nullable()
      .describe('Lo que suman las ventas viejas sin cliente, ya incluido en `total` y `overdue`; `null` si no hay'),
    openingBalances: z
      .object({ balance: z.number(), overdue: z.number(), count: z.int() })
      .nullable()
      .describe('Lo que suman los saldos iniciales (lo que se debía antes de POS), ya incluido en `total` y `overdue`; `null` si no hay'),
    upcoming: z.object({
      amount: z.number().describe('Saldo de las ventas y los saldos iniciales que vencen entre `from` y `to`, sin lo vencido'),
      count: z.int().describe('Cuántas ventas y saldos iniciales suman ese monto'),
      from: z.iso.date().describe('Hoy en Colombia (AAAA-MM-DD)'),
      to: z.iso.date().describe('Siete días después de hoy, incluido'),
    }),
  }),
  'Lo que los clientes le deben al negocio, en la tienda que se ve',
);

const customerRow = component(
  'CustomerReceivable',
  z.object({
    customer: z
      .object({
        id: z.string(),
        firstName: z.string(),
        lastName: z.string(),
        document: z.string().nullable(),
        documentType: z.string().nullable(),
        phone: z.string().nullable(),
        isActive: z.boolean().describe('Un cliente desactivado sigue saliendo mientras deba'),
      })
      .nullable()
      .describe('`null` en la fila «Sin cliente»: las ventas viejas a crédito que no tienen uno, juntas'),
    balance: z.number().describe('Suma de los saldos por cobrar de sus ventas y sus saldos iniciales'),
    overdue: z.number().describe('Lo que tiene vencido'),
    salesCount: z.int().describe('Cuántas ventas con saldo suma'),
    openingBalancesCount: z.int().describe('Cuántos saldos iniciales con saldo suma'),
    oldestDueDate: z.iso.date().nullable().describe('El vencimiento más viejo de esas ventas y saldos iniciales (AAAA-MM-DD, Colombia); `null` si ninguno tiene'),
  }),
  'Un cliente con saldo por cobrar',
);

const receivableSchema = component(
  'AccountsReceivable',
  z.object({
    store: z
      .object({ id: z.string(), name: z.string() })
      .nullable()
      .describe('La tienda que se ve: la pedida por el propietario o la del administrador; `null` si son todas'),
    summary: summarySchema,
    customers: z
      .array(customerRow)
      .describe('Una fila por cliente: primero lo vencido, del vencimiento más viejo al más nuevo; después lo demás por vencimiento'),
  }),
  'Cuentas por cobrar: el resumen y quién debe',
);

const writtenOffSummarySchema = component(
  'WrittenOffSummary',
  z.object({
    count: z.int().describe('Cuántos saldos perdidos vigentes'),
    salesCount: z.int().describe('Cuántos son ventas a crédito'),
    openingBalancesCount: z.int().describe('Cuántos son saldos iniciales'),
    lost: z.number().describe('Lo que se perdió al marcarlos: el saldo de cada uno ese día'),
    recovered: z.number().describe('Lo abonado después de la marca'),
    stillLost: z.number().describe('Lo que sigue perdido: `lost` menos `recovered`; no suma en lo que se debe'),
  }),
  'Las cifras de los saldos perdidos de lo que se ve',
);

const writtenOffRowSchema = component(
  'WrittenOffReceivable',
  z.object({
    kind: z.enum(['SALE', 'OPENING_BALANCE']).describe('`SALE` una venta a crédito; `OPENING_BALANCE` un saldo inicial'),
    id: z.string().describe('El id de la venta o del saldo inicial, según `kind`'),
    number: z.string().nullable().describe('Número de la venta; `null` en un saldo inicial'),
    customer: z.object({ id: z.string(), name: z.string() }).nullable().describe('`null` en una venta vieja sin cliente'),
    store: z.object({ id: z.string(), name: z.string() }),
    dueDate: z.iso.date().nullable().describe('El vencimiento de siempre (AAAA-MM-DD, Colombia): el que vuelve si se deshace la marca; `null` si no tiene'),
    markedAt: z.string().describe('ISO 8601: cuándo se dio por perdido'),
    reason: z.string(),
    markedBy: z.object({ id: z.string(), name: z.string() }).describe('Quién lo marcó: siempre un propietario'),
    lost: z.number().describe('Lo que se perdió: el saldo del día de la marca, sin los abonos anteriores'),
    recovered: z.number().describe('Lo abonado después de la marca'),
    stillLost: z.number().describe('Lo que sigue perdido: `lost` menos `recovered`'),
  }),
  'Un saldo perdido vigente',
);

const writtenOffSchema = component(
  'WrittenOffReceivables',
  z.object({
    store: z
      .object({ id: z.string(), name: z.string() })
      .nullable()
      .describe('La tienda que se ve: la pedida por el propietario o la del administrador; `null` si son todas'),
    summary: writtenOffSummarySchema,
    rows: z.array(writtenOffRowSchema).describe('Los saldos perdidos vigentes, el más reciente primero'),
  }),
  'Los saldos perdidos: cifras y filas',
);

const toWrittenOffRow = (row: WrittenOffRow): z.output<typeof writtenOffRowSchema> => ({
  kind: row.kind,
  id: row.id,
  number: row.number,
  customer: row.customer && { id: row.customer.id, name: receivableName(row.customer) ?? '' },
  store: row.store,
  dueDate: row.dueDate,
  markedAt: row.markedAt.toISOString(),
  reason: row.reason,
  markedBy: row.markedBy,
  lost: row.lost,
  recovered: row.recovered,
  stillLost: row.stillLost,
});

const customerParams = z.object({ id: z.uuid().describe('Id del cliente') });

const storeRef = z.object({ id: z.string(), name: z.string() });

const accountSchema = component(
  'CustomerAccount',
  z.object({
    customer: z
      .object({
        id: z.string(),
        firstName: z.string(),
        lastName: z.string(),
        document: z.string().nullable(),
        documentType: z.string().nullable(),
        phone: z.string().nullable(),
        isActive: z.boolean().describe('Un cliente desactivado se ve mientras deba'),
        createdAt: z.string().describe('ISO 8601: desde cuándo es cliente'),
      })
      .nullable()
      .describe('`null` en la cuenta «Sin cliente»'),
    store: storeRef
      .nullable()
      .describe('La tienda del administrador, la única que ve; `null` para el propietario, que ve todas'),
    summary: z.object({
      balance: z.number().describe('Saldo por cobrar: la suma de lo que falta en sus ventas y sus saldos iniciales. Es la cifra de su fila en `GET /accounts-receivable`'),
      overdue: z.number().describe('Lo vencido de ese saldo'),
      salesCount: z.int().describe('Cuántas ventas con saldo suma'),
      openingBalancesCount: z.int().describe('Cuántos saldos iniciales con saldo suma'),
      storesCount: z.int().describe('En cuántas tiendas debe'),
      upcoming: z.object({
        amount: z.number().describe('Saldo de lo que vence entre `from` y `to`, sin lo vencido'),
        count: z.int(),
        from: z.iso.date(),
        to: z.iso.date(),
      }),
    }),
    debts: z
      .array(
        z.object({
          kind: z.enum(['SALE', 'OPENING_BALANCE']).describe('`SALE` una venta a crédito; `OPENING_BALANCE` un saldo inicial, lo que debía antes de POS'),
          saleId: z.string().nullable().describe('La venta; `null` en un saldo inicial'),
          saleNumber: z.string().nullable().describe('Número de la venta; `null` en un saldo inicial'),
          openingBalanceId: z.string().nullable().describe('El saldo inicial; `null` en una venta'),
          saleDate: z.iso.date().describe('Día de la venta en Colombia; en un saldo inicial, el día en que se anotó'),
          dueDate: z.iso.date().nullable().describe('Vencimiento (AAAA-MM-DD, Colombia); `null` si no tiene'),
          total: z.number(),
          paid: z.number().describe('Lo abonado, sin los pagos con medio Crédito ni los borrados'),
          balance: z.number().describe('Lo que falta: total menos lo abonado'),
          state: z
            .enum(['OVERDUE', 'UPCOMING', 'LATER', 'UNDATED'])
            .describe('`OVERDUE` ya venció; `UPCOMING` vence en los próximos 7 días; `LATER` después; `UNDATED` sin vencimiento'),
          store: storeRef,
        }),
      )
      .describe('Las ventas y los saldos iniciales con saldo, lo que vence primero a lo último y lo que no tiene fecha al final'),
    writtenOff: z
      .object({ summary: writtenOffSummarySchema, rows: z.array(writtenOffRowSchema) })
      .describe('Lo que se dio por perdido de este cliente, aparte: no suma en `summary` ni en `debts`'),
    payments: z
      .array(
        z.object({
          id: z.string(),
          paymentDate: z.string().describe('ISO 8601'),
          amount: z.number(),
          allocationId: z
            .string()
            .nullable()
            .describe('El reparto que lo hizo, el mismo `allocationId` de `POST /customers/{id}/payments`; `null` si no vino de un reparto o es anterior a #939'),
          paymentMethod: z.object({
            id: z.string(),
            name: z.string(),
            type: z.enum(['CASH', 'CARD', 'TRANSFER', 'CREDIT', 'CHECK', 'OTHER']),
          }),
          sale: z.object({ id: z.string(), saleNumber: z.string() }).nullable().describe('La venta del abono; `null` si es de un saldo inicial'),
          openingBalance: z.object({ id: z.string() }).nullable().describe('El saldo inicial del abono; `null` si es de una venta'),
          store: storeRef,
        }),
      )
      .describe(`Los últimos ${ACCOUNT_PAYMENTS_LIMIT} abonos a sus ventas a crédito y a sus saldos iniciales (también a los ya saldados), del más reciente al más antiguo`),
  }),
  'La cuenta de un cliente: lo que debe venta por venta y sus abonos',
);

const warningSchema = z.object({
  kind: z.enum(['SUNDAY', 'HOLIDAY', 'OUT_OF_HOURS', 'ALREADY_OPENED']),
  title: z.string().describe('Lo principal de la advertencia, para ir en negrilla'),
  detail: z.string().describe('El resto de la advertencia'),
});

const collectionMessageSchema = component(
  'CollectionMessage',
  z.object({
    customer: z.object({ id: z.string(), firstName: z.string() }),
    unavailable: z
      .enum(['NO_PHONE', 'NO_BALANCE'])
      .nullable()
      .describe('Por qué no hay mensaje: `NO_PHONE` sin un celular colombiano de 10 dígitos, `NO_BALANCE` sin saldo en lo que se ve. `null` si hay mensaje'),
    phone: z.string().nullable().describe('El celular para WhatsApp: indicativo 57 y 10 dígitos, sin espacios ni signos'),
    phoneLabel: z.string().nullable().describe('El mismo celular para mostrar: +57 300 482 1937'),
    message: z.string().nullable().describe('El texto de cobro, con las cifras que ve quien lo pide'),
    url: z.string().nullable().describe('Enlace wa.me que abre WhatsApp con `message` escrito; POS no envía nada'),
    warnings: z
      .array(warningSchema)
      .describe('Advertencias que no bloquean: fuera del horario de la Ley 2300 de 2023, domingo, festivo o un mensaje ya abierto hoy a ese cliente'),
  }),
  'El mensaje de cobro por WhatsApp de un cliente',
);

const collectionOpenedSchema = component(
  'CollectionMessageOpened',
  z.object({ openedAt: z.string().describe('ISO 8601') }),
  'Se registró que se abrió el mensaje',
);

const toAccount = (account: CustomerAccount): z.output<typeof accountSchema> => ({
  customer: account.customer ? { ...account.customer, createdAt: account.customer.createdAt.toISOString() } : null,
  store: account.store,
  summary: account.summary,
  writtenOff: { summary: account.writtenOff.summary, rows: account.writtenOff.rows.map(toWrittenOffRow) },
  debts: account.debts.map((debt) => ({
    kind: debt.kind,
    saleId: debt.kind === 'SALE' ? debt.saleId : null,
    saleNumber: debt.kind === 'SALE' ? debt.saleNumber : null,
    openingBalanceId: debt.kind === 'OPENING_BALANCE' ? debt.openingBalanceId : null,
    saleDate: debt.date,
    dueDate: debt.dueDate,
    total: debt.total,
    paid: debt.paid,
    balance: debt.balance,
    state: debt.state,
    store: debt.store,
  })),
  payments: account.payments.map(({ reference: _reference, ...payment }) => ({
    ...payment,
    paymentDate: payment.paymentDate.toISOString(),
    paymentMethod: { ...payment.paymentMethod, type: payment.paymentMethod.type as z.output<typeof accountSchema>['payments'][number]['paymentMethod']['type'] },
  })),
});

const abonoAmount = money.positive('El monto del abono debe ser mayor que cero');

const allocationQuery = z.object({
  amount: z.coerce
    .number()
    .positive('El monto del abono debe ser mayor que cero')
    .max(9_999_999_999.99, 'El monto es demasiado grande')
    .multipleOf(0.01, 'El monto admite como mucho dos decimales')
    .describe('Lo que entregó el cliente, en COP'),
});

const dueState = z
  .enum(['OVERDUE', 'UPCOMING', 'LATER', 'UNDATED'])
  .describe('`OVERDUE` ya venció; `UPCOMING` vence en los próximos 7 días; `LATER` después; `UNDATED` sin vencimiento');

const allocationSchema = component(
  'CustomerPaymentAllocation',
  z.object({
    customerId: z.string(),
    amount: z.number().describe('El monto pedido'),
    balance: z
      .number()
      .describe('Lo que debe el cliente en lo que ve quien cobra: es lo máximo que se puede recibir. Si `amount` lo pasa, `lines` reparte solo hasta aquí'),
    store: storeRef
      .nullable()
      .describe('La tienda del administrador, la única que cobra; `null` para el propietario, que cobra en todas'),
    lines: z
      .array(
        z.object({
          kind: z.enum(['SALE', 'OPENING_BALANCE']).describe('`SALE` una venta a crédito; `OPENING_BALANCE` un saldo inicial'),
          saleId: z.string().nullable().describe('La venta; `null` en un saldo inicial'),
          saleNumber: z.string().nullable().describe('Número de la venta; `null` en un saldo inicial'),
          openingBalanceId: z.string().nullable().describe('El saldo inicial; `null` en una venta'),
          saleDate: z.iso.date().describe('Día de la venta en Colombia; en un saldo inicial, el día en que se anotó'),
          dueDate: z.iso.date().nullable().describe('Vencimiento (AAAA-MM-DD, Colombia); `null` si no tiene'),
          state: dueState,
          store: storeRef,
          balance: z.number().describe('Lo que falta antes del abono'),
          amount: z.number().describe('Lo que se le abona; 0 si el monto no alcanza a llegar'),
          remaining: z.number().describe('Lo que queda después del abono'),
        }),
      )
      .describe('Cada venta y saldo inicial con saldo, en el orden del reparto: primero lo que vence antes, lo que no tiene vencimiento al final y los empates por fecha de la venta o del saldo inicial'),
  }),
  'Vista previa de un abono repartido: cómo quedaría cada venta y cada saldo inicial',
);

const splitAbonoRequest = component(
  'SplitCustomerPaymentRequest',
  z.strictObject({
    amount: abonoAmount.describe('Lo que entregó el cliente; no puede pasar de lo que debe en lo que ve quien cobra'),
    paymentMethodId: z.uuid().describe('Medio de pago activo; «Crédito» se rechaza'),
    reference: optionalText(255),
    notes: optionalText(2000).describe('Va en cada abono del reparto'),
    allocation: z
      .array(
        z
          .strictObject({
            saleId: z.uuid().optional().describe('La venta que recibe esta parte'),
            openingBalanceId: z.uuid().optional().describe('El saldo inicial que recibe esta parte'),
            amount: abonoAmount,
          })
          .refine((line) => (line.saleId === undefined) !== (line.openingBalanceId === undefined), {
            message: 'Cada parte va a una venta o a un saldo inicial, no a las dos',
            path: ['saleId'],
          }),
      )
      .max(500)
      .describe('El reparto de la vista previa, solo lo que recibe algo y en su orden: cada parte lleva `saleId` o `openingBalanceId`. Si ya no es el que calcula POS, 409 sin guardar nada'),
  }),
  'Recibir un abono que POS reparte entre las ventas y los saldos iniciales del cliente',
);

const splitAbonoResult = component(
  'SplitCustomerPayment',
  z.object({
    allocationId: z.string().nullable().describe('Une los abonos del reparto en la Bitácora; `null` si quedó en una sola venta'),
    customerId: z.string(),
    amount: z.number(),
    balance: z.number().describe('Lo que el cliente sigue debiendo en lo que ve quien cobra'),
    payments: z
      .array(
        z.object({
          id: z
            .string()
            .describe('Id del abono: se corrige o se borra en `/sales/{id}/payments/{paymentId}` o en `/accounts-receivable/opening-balances/{id}/payments/{paymentId}`'),
          kind: z.enum(['SALE', 'OPENING_BALANCE']),
          saleId: z.string().nullable().describe('`null` en un saldo inicial'),
          saleNumber: z.string().nullable().describe('`null` en un saldo inicial'),
          openingBalanceId: z.string().nullable().describe('`null` en una venta'),
          amount: z.number(),
          remaining: z.number().describe('Lo que le queda a la venta o al saldo inicial; 0 si quedó pagado'),
        }),
      )
      .describe('Un abono por venta o saldo inicial, en el orden del reparto'),
  }),
  'Los abonos que dejó el reparto',
);

const toAllocation = (preview: CustomerPaymentPreview): z.output<typeof allocationSchema> => ({
  customerId: preview.customerId,
  amount: preview.amount,
  balance: preview.balance,
  store: preview.store,
  lines: preview.lines.map((line) => ({
    kind: line.kind,
    saleId: line.saleId,
    saleNumber: line.saleNumber,
    openingBalanceId: line.openingBalanceId,
    saleDate: line.saleDate,
    dueDate: line.dueDate,
    state: line.state,
    store: line.store,
    balance: line.balance,
    amount: line.amount,
    remaining: line.remaining,
  })),
});

const toSplit = (result: RecordedSplitAbono): z.output<typeof splitAbonoResult> => result;

const OWNER = { roles: ['OWNER'] } as const;

const openingAmount = money.positive('El monto debe ser mayor a 0').multipleOf(0.01, 'El monto admite como mucho dos decimales');

const dueDate = z.iso.date('Usa el formato AAAA-MM-DD');

const newCustomer = z
  .strictObject({
    firstName: nameField,
    lastName: z.string().trim().min(1, 'El apellido es requerido').max(255, 'No puede superar 255 caracteres'),
    document: optionalField,
    documentType: optionalField,
    phone: optionalField,
  })
  .describe('Cliente nuevo, creado en la misma transacción (queda en la Bitácora como cualquier cliente)');

const openingBalanceRequest = component(
  'CreateCustomerOpeningBalanceRequest',
  z
    .strictObject({
      customerId: z.uuid().optional().describe('Cliente del negocio, también uno desactivado'),
      customer: newCustomer.optional(),
      storeId: z.uuid().describe('Tienda donde se le fió: de ella depende qué administrador lo ve'),
      amount: openingAmount.describe('Lo que debe hoy, en COP'),
      dueDate: dueDate.describe('Cuándo vence (AAAA-MM-DD, Colombia); puede ser una fecha pasada, y entonces sale vencido'),
      notes: optionalText(500),
    })
    .refine((body) => (body.customerId === undefined) !== (body.customer === undefined), {
      message: 'Escoge un cliente o crea uno nuevo, no las dos cosas',
      path: ['customerId'],
    }),
  'Saldo inicial de un cliente: lo que ya debía antes de usar POS. Lleva `customerId` o `customer`, nunca los dos',
);

const updateOpeningBalanceRequest = component(
  'UpdateCustomerOpeningBalanceRequest',
  z
    .strictObject({
      customerId: z.uuid().describe('Otro cliente del negocio'),
      storeId: z.uuid().describe('Otra tienda del negocio'),
      amount: openingAmount.describe('Monto nuevo'),
      dueDate: dueDate.describe('Vencimiento nuevo; puede ser una fecha pasada'),
      notes: optionalText(500),
    })
    .partial()
    .refine(hasChanges, NO_CHANGES_MESSAGE),
  'Lo que cambia de un saldo inicial de cliente; lo que no se envía se queda como está',
);

const openingBalanceParams = z.object({ id: z.uuid().describe('Id del saldo inicial') });

const openingPaymentParams = openingBalanceParams.extend({ paymentId: z.uuid().describe('Id del abono') });

const openingAbonoRequest = component(
  'CustomerOpeningBalancePaymentRequest',
  z.strictObject({
    paymentMethodId: z.uuid().describe('Medio de pago activo; «Crédito» se rechaza'),
    amount: abonoAmount.describe('No puede superar lo que falta del saldo inicial'),
    reference: optionalText(255),
    notes: optionalText(2000),
  }),
  'Un abono a un saldo inicial',
);

const openingAbonoChange = component(
  'UpdateCustomerOpeningBalancePaymentRequest',
  z
    .strictObject({
      amount: abonoAmount.optional().describe('No puede superar lo que falta del saldo inicial'),
      reference: optionalText(255),
      notes: optionalText(2000),
      paymentDate: z.iso
        .datetime({ offset: true, message: 'Usa una fecha y hora ISO 8601' })
        .optional()
        .describe('Fecha en que se recibió el abono'),
    })
    .refine((change) => Object.values(change).some((value) => value !== undefined), 'Envía lo que quieres cambiar'),
  'Lo que cambia de un abono a un saldo inicial; lo que no se envía se queda como está',
);

const openingBalanceSchema = component(
  'CustomerOpeningBalance',
  z.object({
    id: z.string(),
    customer: z.object({
      id: z.string(),
      firstName: z.string(),
      lastName: z.string(),
      document: z.string().nullable(),
      documentType: z.string().nullable(),
      phone: z.string().nullable(),
      isActive: z.boolean(),
    }),
    store: storeRef,
    amount: z.number().describe('Lo que debía al anotarlo'),
    paid: z.number().describe('Lo abonado'),
    balance: z.number().describe('Lo que falta'),
    dueDate: z.iso.date().describe('Vencimiento (AAAA-MM-DD, Colombia)'),
    state: z
      .enum(['OVERDUE', 'UPCOMING', 'LATER', 'UNDATED', 'WRITTEN_OFF'])
      .describe('`OVERDUE` ya venció; `UPCOMING` vence en los próximos 7 días; `LATER` después; `WRITTEN_OFF` se dio por perdido y no está vencido'),
    notes: z.string().nullable(),
    createdAt: z.string().describe('ISO 8601: cuándo se anotó'),
    createdBy: z.object({ id: z.string(), name: z.string() }).describe('Quién lo anotó'),
    payments: z
      .array(
        z.object({
          id: z.string(),
          paymentDate: z.string().describe('ISO 8601'),
          amount: z.number(),
          paymentMethod: z.object({
            id: z.string(),
            name: z.string(),
            type: z.enum(['CASH', 'CARD', 'TRANSFER', 'CREDIT', 'CHECK', 'OTHER']),
          }),
          reference: z.string().nullable(),
          notes: z.string().nullable(),
          lockReason: z
            .string()
            .nullable()
            .describe('Por qué quien pregunta no puede corregir ni borrar este abono (turno en cierre, cerrado o de otra persona); `null` si puede'),
          recovered: recoveredField,
        }),
      )
      .describe('Sus abonos, del más reciente al más antiguo. Se corrigen o se borran en `/accounts-receivable/opening-balances/{id}/payments/{paymentId}`'),
    canChange: z.boolean().describe('Si quien pregunta puede editarlo o borrarlo: solo el propietario, mientras no tenga abonos ni esté perdido'),
    writeOff: writeOffSchema.nullable().describe('Saldo perdido vigente; `null` si no está perdido'),
  }),
  'Un saldo inicial de un cliente: lo que debía antes de usar POS. No es una venta',
);

const openingBalanceRemoved = component('CustomerOpeningBalanceRemoved', z.object({ id: z.string() }), 'El saldo inicial borrado');

type OpeningBalanceBody = z.output<typeof openingBalanceSchema>;

const toOpeningBalance = (detail: CustomerOpeningBalanceDetail): OpeningBalanceBody => ({
  ...detail,
  createdAt: detail.createdAt.toISOString(),
  writeOff: toWriteOff(detail.writeOff),
  payments: detail.payments.map((payment) => ({
    ...payment,
    paymentDate: payment.paymentDate.toISOString(),
    paymentMethod: { ...payment.paymentMethod, type: payment.paymentMethod.type as OpeningBalanceBody['payments'][number]['paymentMethod']['type'] },
  })),
});

export const createAccountsReceivableRoutes = (actors: ActorResolver) => [
  defineRoute({
    method: 'get',
    path: '/accounts-receivable',
    operationId: 'getAccountsReceivable',
    tag: 'Cuentas por cobrar',
    summary:
      'Total por cobrar, lo vencido, lo de los próximos 7 días y una fila por cliente con saldo. El propietario ve todas las tiendas o una; el administrador, solo la suya. 404 si la tienda pedida no es del negocio',
    access: 'session',
    query: receivableQuery,
    responses: { 200: { description: 'Las cuentas por cobrar', schema: receivableSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const filters = validate(receivableQuery, req.query);
    return { status: 200, body: await getAccountsReceivable(prisma, actor, filters) };
  }),
  defineRoute({
    method: 'get',
    path: '/accounts-receivable/written-off',
    operationId: 'getWrittenOffReceivables',
    tag: 'Cuentas por cobrar',
    summary:
      'Los saldos perdidos vigentes (el filtro «Perdidos»): una fila por venta o saldo inicial con cliente, fecha, motivo, lo perdido y lo recuperado, y las tarjetas con sus sumas. Cualquier miembro: el propietario ve todas las tiendas o una; el administrador, solo la suya. `search` solo filtra las filas. 404 si la tienda pedida no es del negocio',
    access: 'session',
    query: receivableQuery,
    problems: [404],
    responses: { 200: { description: 'Los saldos perdidos', schema: writtenOffSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const filters = validate(receivableQuery, req.query);
    const { rows, ...rest } = await getWrittenOffReceivables(prisma, actor, filters);
    return { status: 200, body: { ...rest, rows: rows.map(toWrittenOffRow) } };
  }),
  defineRoute({
    method: 'get',
    path: '/accounts-receivable/customers/:id',
    operationId: 'getCustomerAccount',
    tag: 'Cuentas por cobrar',
    summary:
      'La cuenta de un cliente: lo que debe venta por venta (con su vencimiento, total, abonado y lo que falta) y sus abonos. El propietario ve todas las tiendas; el administrador, solo la suya: si el cliente no debe en ella, recibe todo en cero. 404 si el cliente no es del negocio',
    access: 'session',
    params: customerParams,
    responses: { 200: { description: 'La cuenta del cliente', schema: accountSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const { id } = validate(customerParams, req.params);
    return { status: 200, body: toAccount(await getCustomerAccount(prisma, actor, { customerId: id })) };
  }),
  defineRoute({
    method: 'get',
    path: '/accounts-receivable/without-customer',
    operationId: 'getWithoutCustomerAccount',
    tag: 'Cuentas por cobrar',
    summary:
      'La cuenta «Sin cliente»: las ventas viejas a crédito que no tienen cliente, cada una con su saldo y sus abonos. Pueden ser personas distintas, por eso cada venta se abona por separado. El administrador ve solo las de su tienda',
    access: 'session',
    responses: { 200: { description: 'La cuenta «Sin cliente»', schema: accountSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    return { status: 200, body: toAccount(await getCustomerAccount(prisma, actor, { withoutCustomer: true })) };
  }),
  defineRoute({
    method: 'get',
    path: '/accounts-receivable/customers/:id/payment-allocation',
    operationId: 'previewCustomerPayment',
    tag: 'Cuentas por cobrar',
    summary:
      'Vista previa de un abono repartido: cómo se repartiría un monto entre las ventas y los saldos iniciales con saldo del cliente. Primero lo que vence antes; lo que no tiene vencimiento va al final y los empates van por fecha de la venta o del saldo inicial. No guarda nada. El administrador reparte solo entre lo de su tienda. 404 si el cliente no es del negocio',
    access: 'session',
    params: customerParams,
    query: allocationQuery,
    responses: { 200: { description: 'El reparto', schema: allocationSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const { id } = validate(customerParams, req.params);
    const { amount } = validate(allocationQuery, req.query);
    return { status: 200, body: toAllocation(await previewCustomerPayment(prisma, actor, id, amount)) };
  }),
  defineRoute({
    method: 'post',
    path: '/accounts-receivable/customers/:id/payments',
    operationId: 'recordSplitCustomerPayment',
    tag: 'Cuentas por cobrar',
    summary:
      'Recibir un abono y repartirlo entre las ventas y los saldos iniciales con saldo del cliente: queda un abono en cada venta o saldo inicial, todos en el turno abierto propio, en una transacción y cada uno en la Bitácora; después cada abono se corrige o se borra por separado en su venta o su saldo inicial. Bloquea las ventas del cliente por id, después sus saldos iniciales por id y al final el turno, y vuelve a calcular el reparto. 409 sin turno abierto, con el turno en cierre o si el reparto ya no es el que se envió (otro abono entró mientras tanto): no guarda nada y hay que pedir la vista previa otra vez. 422 si el monto pasa de lo que debe el cliente en lo que ve quien cobra, si no debe nada, si el reparto no suma el monto o si el medio de pago está inactivo o es Crédito. «Sin cliente» no admite abono repartido. El administrador, solo en las ventas de su tienda',
    access: 'session',
    params: customerParams,
    body: splitAbonoRequest,
    idempotent: true,
    problems: [409],
    responses: { 201: { description: 'Los abonos y lo que sigue debiendo el cliente', schema: splitAbonoResult } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const key = idempotencyKeyOf(req);
    const { id } = validate(customerParams, req.params);
    const input = validate(splitAbonoRequest, req.body);
    return runIdempotent(prisma, actor, { key, operation: 'recordSplitCustomerPayment', payload: { id, ...input } }, async (tx) => ({
      status: 201 as const,
      body: toSplit(await recordCustomerPayment(tx, actor, id, input)),
    }));
  }),
  defineRoute({
    method: 'post',
    path: '/accounts-receivable/opening-balances',
    operationId: 'createCustomerOpeningBalance',
    tag: 'Cuentas por cobrar',
    summary:
      'Anotar un saldo inicial: lo que un cliente ya debía antes de usar POS, con tienda, monto, vencimiento (puede ser pasado) y nota. El cliente puede crearse en el mismo paso. No es una venta: no mueve el stock, no tiene turno ni vendedor y no entra en los reportes de ventas ni en la ganancia; sí suma en Cuentas por cobrar. 422 si el cliente o la tienda no son del negocio. Queda en la Bitácora. Solo el propietario',
    access: 'session',
    body: openingBalanceRequest,
    idempotent: true,
    problems: [409],
    responses: { 201: { description: 'El saldo inicial anotado', schema: openingBalanceSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const key = idempotencyKeyOf(req);
    const input = validate(openingBalanceRequest, req.body);
    return runIdempotent(prisma, actor, { key, operation: 'createCustomerOpeningBalance', payload: input }, async (tx) => {
      const id = await createCustomerOpeningBalance(tx, actor, input);
      return { status: 201 as const, body: toOpeningBalance(await getCustomerOpeningBalance(tx, actor, id)) };
    });
  }),
  defineRoute({
    method: 'get',
    path: '/accounts-receivable/opening-balances/:id',
    operationId: 'getCustomerOpeningBalance',
    tag: 'Cuentas por cobrar',
    summary:
      'Un saldo inicial de un cliente, con lo abonado y lo que falta. El administrador ve solo los de su tienda; 404 si es de otra tienda o de otro negocio',
    access: 'session',
    params: openingBalanceParams,
    responses: { 200: { description: 'El saldo inicial', schema: openingBalanceSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const { id } = validate(openingBalanceParams, req.params);
    return { status: 200, body: toOpeningBalance(await getCustomerOpeningBalance(prisma, actor, id)) };
  }),
  defineRoute({
    method: 'patch',
    path: '/accounts-receivable/opening-balances/:id',
    operationId: 'updateCustomerOpeningBalance',
    tag: 'Cuentas por cobrar',
    summary:
      'Corregir un saldo inicial de un cliente: cliente, tienda, monto, vencimiento o nota. Queda en la Bitácora solo lo que cambió. Sin `Idempotency-Key`: repetirlo deja lo mismo. 404 si no es del negocio; 409 si ya tiene abonos. Solo el propietario',
    access: 'session',
    params: openingBalanceParams,
    body: updateOpeningBalanceRequest,
    problems: [409],
    responses: { 200: { description: 'El saldo inicial como quedó', schema: openingBalanceSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { id } = validate(openingBalanceParams, req.params);
    const changes = validate(updateOpeningBalanceRequest, req.body);
    const detail = await prisma.$transaction(async (tx) => {
      await updateCustomerOpeningBalance(tx, actor, id, changes);
      return getCustomerOpeningBalance(tx, actor, id);
    });
    return { status: 200, body: toOpeningBalance(detail) };
  }),
  defineRoute({
    method: 'delete',
    path: '/accounts-receivable/opening-balances/:id',
    operationId: 'deleteCustomerOpeningBalance',
    tag: 'Cuentas por cobrar',
    summary:
      'Borrar un saldo inicial de un cliente: borrado lógico, deja de sumar en Cuentas por cobrar. Queda en la Bitácora cómo estaba. Sin `Idempotency-Key`: repetirlo responde 404. 409 si ya tiene abonos. Solo el propietario',
    access: 'session',
    params: openingBalanceParams,
    problems: [409],
    responses: { 200: { description: 'El saldo inicial borrado', schema: openingBalanceRemoved } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { id } = validate(openingBalanceParams, req.params);
    await prisma.$transaction((tx) => deleteCustomerOpeningBalance(tx, actor, id));
    return { status: 200, body: { id } };
  }),
  defineRoute({
    method: 'get',
    path: '/accounts-receivable/customers/:id/collection-message',
    operationId: 'getCollectionMessage',
    tag: 'Cuentas por cobrar',
    summary:
      'El mensaje de cobro por WhatsApp de un cliente: el texto con las cifras que ve quien lo pide (el administrador, solo su tienda), el celular con indicativo 57, el enlace y las advertencias que no bloquean (horario de la Ley 2300 de 2023, domingo, festivo o un mensaje ya abierto hoy). Sin celular válido o sin saldo no hay mensaje (`unavailable`). 404 si el cliente no es del negocio. POS no envía nada',
    access: 'session',
    params: customerParams,
    responses: { 200: { description: 'El mensaje y sus advertencias', schema: collectionMessageSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const { id } = validate(customerParams, req.params);
    return { status: 200, body: await getCollectionMessage(prisma, actor, id) };
  }),
  defineRoute({
    method: 'post',
    path: '/accounts-receivable/customers/:id/collection-message/opened',
    operationId: 'recordCollectionMessageOpened',
    tag: 'Cuentas por cobrar',
    summary:
      'Registrar que se abrió WhatsApp con el mensaje de cobro de un cliente: guarda el día y quién, nunca el texto ni si se envió, y queda en la Bitácora. Sirve para advertir de un segundo mensaje el mismo día. Sin `Idempotency-Key`: repetirlo solo agrega otro registro del mismo día. 409 si no hay celular válido o saldo; 404 si el cliente no es del negocio',
    access: 'session',
    params: customerParams,
    problems: [409],
    responses: { 201: { description: 'Registrado', schema: collectionOpenedSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const { id } = validate(customerParams, req.params);
    const { openedAt } = await prisma.$transaction((tx) => recordCollectionOpened(tx, actor, id));
    return { status: 201, body: { openedAt: openedAt.toISOString() } };
  }),
  defineRoute({
    method: 'post',
    path: '/accounts-receivable/opening-balances/:id/write-off',
    operationId: 'writeOffCustomerOpeningBalance',
    tag: 'Cuentas por cobrar',
    summary:
      'Dar por perdido todo lo que falta de un saldo inicial, vencido o no, con su motivo. Deja de sumar en Cuentas por cobrar, lo vencido y el Aviso de vencimientos; no recibe abonos ni se edita mientras siga perdido. Bloquea el saldo inicial antes de leer sus abonos. Queda en la Bitácora. 409 si ya está pagado o perdido. Solo el propietario (403)',
    access: 'session',
    params: openingBalanceParams,
    body: writeOffRequest,
    idempotent: true,
    problems: [403, 409],
    responses: { 201: { description: 'El saldo inicial perdido', schema: openingBalanceSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const key = idempotencyKeyOf(req);
    const { id } = validate(openingBalanceParams, req.params);
    const input = validate(writeOffRequest, req.body);
    return runIdempotent(prisma, actor, { key, operation: 'writeOffCustomerOpeningBalance', payload: { id, ...input } }, async (tx) => {
      await writeOffOpeningBalance(tx, actor, id, input);
      return { status: 201 as const, body: toOpeningBalance(await getCustomerOpeningBalance(tx, actor, id)) };
    });
  }),
  defineRoute({
    method: 'delete',
    path: '/accounts-receivable/opening-balances/:id/write-off',
    operationId: 'undoCustomerOpeningBalanceWriteOff',
    tag: 'Cuentas por cobrar',
    summary:
      'Deshacer el saldo inicial perdido: lo que falta vuelve a deber con su vencimiento de siempre y se puede volver a dar por perdido. Queda en la Bitácora. Sin `Idempotency-Key`. 409 si no está perdido. Solo el propietario (403)',
    access: 'session',
    params: openingBalanceParams,
    problems: [403, 409],
    responses: { 200: { description: 'El saldo inicial otra vez por cobrar', schema: openingBalanceSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const { id } = validate(openingBalanceParams, req.params);
    const detail = await prisma.$transaction(async (tx) => {
      await undoOpeningBalanceWriteOff(tx, actor, id);
      return getCustomerOpeningBalance(tx, actor, id);
    });
    return { status: 200, body: toOpeningBalance(detail) };
  }),
  defineRoute({
    method: 'post',
    path: '/accounts-receivable/opening-balances/:id/payments',
    operationId: 'addCustomerOpeningBalancePayment',
    tag: 'Cuentas por cobrar',
    summary:
      'Registrar un abono a un saldo inicial en el turno abierto propio, como el de una venta a crédito: el efectivo cuenta en el arqueo y cualquier medio sale en el reporte de cierre y en Entradas y salidas de dinero, pero no en los reportes de ventas ni en la ganancia. Bloquea el saldo inicial y luego el turno. Desde el primer abono el saldo inicial ya no se edita ni se borra. 404 si no es del negocio o, para el administrador, de otra tienda; 409 sin turno abierto o con el turno en cierre; 422 si supera lo que falta o si el medio de pago está inactivo o es Crédito',
    access: 'session',
    params: openingBalanceParams,
    body: openingAbonoRequest,
    idempotent: true,
    problems: [409],
    responses: { 201: { description: 'El saldo inicial con el abono', schema: openingBalanceSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const key = idempotencyKeyOf(req);
    const { id } = validate(openingBalanceParams, req.params);
    const input = validate(openingAbonoRequest, req.body);
    return runIdempotent(prisma, actor, { key, operation: 'addCustomerOpeningBalancePayment', payload: { id, ...input } }, async (tx) => {
      await addOpeningBalancePayment(tx, actor, id, input);
      return { status: 201 as const, body: toOpeningBalance(await getCustomerOpeningBalance(tx, actor, id)) };
    });
  }),
  defineRoute({
    method: 'patch',
    path: '/accounts-receivable/opening-balances/:id/payments/:paymentId',
    operationId: 'updateCustomerOpeningBalancePayment',
    tag: 'Cuentas por cobrar',
    summary:
      'Corregir un abono a un saldo inicial mientras su turno siga abierto; el administrador, solo los de su propio turno (403). 409 con el turno en cierre o cerrado; 422 si supera el saldo inicial',
    access: 'session',
    params: openingPaymentParams,
    body: openingAbonoChange,
    idempotent: true,
    problems: [409],
    responses: { 200: { description: 'El saldo inicial con el abono corregido', schema: openingBalanceSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const key = idempotencyKeyOf(req);
    const { id, paymentId } = validate(openingPaymentParams, req.params);
    const input = validate(openingAbonoChange, req.body);
    return runIdempotent(
      prisma,
      actor,
      { key, operation: 'updateCustomerOpeningBalancePayment', payload: { id, paymentId, ...input } },
      async (tx) => {
        await updateOpeningBalancePayment(tx, actor, { openingBalanceId: id, paymentId }, {
          ...input,
          paymentDate: input.paymentDate === undefined ? undefined : new Date(input.paymentDate),
        });
        return { status: 200 as const, body: toOpeningBalance(await getCustomerOpeningBalance(tx, actor, id)) };
      },
    );
  }),
  defineRoute({
    method: 'delete',
    path: '/accounts-receivable/opening-balances/:id/payments/:paymentId',
    operationId: 'deleteCustomerOpeningBalancePayment',
    tag: 'Cuentas por cobrar',
    summary:
      'Borrar un abono a un saldo inicial mientras su turno siga abierto; el administrador, solo los de su propio turno (403). 409 con el turno en cierre o cerrado',
    access: 'session',
    params: openingPaymentParams,
    idempotent: true,
    problems: [409],
    responses: { 200: { description: 'El saldo inicial sin el abono', schema: openingBalanceSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const key = idempotencyKeyOf(req);
    const { id, paymentId } = validate(openingPaymentParams, req.params);
    return runIdempotent(prisma, actor, { key, operation: 'deleteCustomerOpeningBalancePayment', payload: { id, paymentId } }, async (tx) => {
      await deleteOpeningBalancePayment(tx, actor, { openingBalanceId: id, paymentId });
      return { status: 200 as const, body: toOpeningBalance(await getCustomerOpeningBalance(tx, actor, id)) };
    });
  }),
];
