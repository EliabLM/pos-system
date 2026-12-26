import { fromNodeHeaders } from 'better-auth/node';
import { z } from 'zod';
import type { ActorResolver } from '@pos/core/actor';
import { prisma } from '@pos/core/db';
import { runIdempotent } from '@pos/core/idempotency';
import {
  deleteLoan,
  getLoan,
  getLoansSummary,
  listLoans,
  MAX_LENDER,
  recordLoan,
  suggestLenders,
  updateLoan,
  type LoanDetail,
  type LoanDiscountView,
  type LoanPaymentView,
  type LoanView,
} from '@pos/core/loans';
import { deleteLoanPayment, recordLoanPayment, recordLoanPrepayment, updateLoanPayment } from '@pos/core/loan-payments';
import { deleteLoanDiscount, MAX_REASON, recordLoanDiscount } from '@pos/core/loan-adjustments';
import {
  MAX_RECEIPTS_PER_LOAN,
  addLoanPaymentReceipt,
  addLoanReceipt,
  removeLoanPaymentReceipt,
  removeLoanReceipt,
} from '@pos/core/loan-receipts';
import type { ImageStorage } from '@pos/core/images';
import { LOAN_PLAN_FREQUENCIES, LOAN_PLAN_KINDS, MAX_LOAN_INSTALLMENTS, MAX_MONTHLY_RATE } from '@pos/core/loan-plan';
import { removeLoanPlan, setLoanPlan } from '@pos/core/loan-plans';
import { defineRoute } from '../contract/route.js';
import { component } from '../contract/schemas.js';
import { idempotencyKeyOf } from '../shared/infra/http/idempotency.js';
import { hasChanges, NO_CHANGES_MESSAGE } from '../shared/infra/http/fields.js';
import { validate } from '../shared/infra/http/validate.js';
import { money, optionalText } from '../sales/sales.route.js';
import { UnavailableError } from '../shared/domain/errors.js';
import { paymentReceiptSchema, toPaymentReceipts, type ReceiptUrl } from '../purchases/purchases.route.js';

const businessDay = z.iso.date('Usa el formato AAAA-MM-DD');

const amount = money.positive('El monto debe ser mayor a 0').multipleOf(0.01, 'El monto admite como mucho dos decimales');

const lender = z.string().trim().min(1, 'Escribe quién te prestó').max(MAX_LENDER, `No puede superar ${MAX_LENDER} caracteres`);

const disbursementRequest = z
  .strictObject({
    date: businessDay.describe('Día en que entró la plata (AAAA-MM-DD, hora de Colombia); no puede ser futuro ni anterior al préstamo'),
    paymentMethodId: z.uuid().describe('Medio de pago activo de la organización por donde entró; nunca uno de tipo `CREDIT`'),
    amount: amount
      .optional()
      .describe('Plata que entregaron, en COP; sin ella, todo el capital. No puede superar el capital: lo que falte son otros cobros'),
  })
  .describe('La plata entró al negocio: cuenta como entrada de dinero');

const frequencySchema = z
  .enum(LOAN_PLAN_FREQUENCIES)
  .describe('`DAILY` todos los días del calendario, con domingos y festivos; `WEEKLY` cada 7 días; `BIWEEKLY` cada 15 días; `MONTHLY` el mismo día de cada mes (o el último si el mes es más corto)');

const kindSchema = z
  .enum(LOAN_PLAN_KINDS)
  .describe('`EQUAL` cuotas iguales; `INTEREST_ONLY` cada cuota es solo de intereses y la última cobra también todo el capital');

const planRequest = component(
  'LoanPlanRequest',
  z.strictObject({
    kind: kindSchema.optional().describe('Tipo de plan; sin él, `EQUAL`. En `INTEREST_ONLY` no se envían `installments` ni `total`: las cuotas salen de la frecuencia, la primera fecha y la fecha final'),
    frequency: frequencySchema,
    installments: z
      .int('El número de cuotas debe ser un entero')
      .min(1, `El número de cuotas va de 1 a ${MAX_LOAN_INSTALLMENTS}`)
      .max(MAX_LOAN_INSTALLMENTS, `El número de cuotas va de 1 a ${MAX_LOAN_INSTALLMENTS}`)
      .optional()
      .describe(`Número de cuotas, de 1 a ${MAX_LOAN_INSTALLMENTS}; obligatorio en \`EQUAL\``),
    installmentAmount: money
      .positive('El valor de la cuota debe ser mayor a 0')
      .multipleOf(0.01, 'El valor de la cuota admite como mucho dos decimales')
      .describe('Valor de cada cuota en COP, con capital e intereses; en `INTEREST_ONLY`, el valor de los intereses de cada cuota. Es lo que vale: la tasa solo ayuda a calcularlo'),
    firstDate: businessDay.describe('Día de la primera cuota (AAAA-MM-DD); puede ser futuro, nunca antes del préstamo'),
    finalDate: businessDay
      .optional()
      .describe('Solo en `INTEREST_ONLY` y obligatoria: el día de la última cuota, que cobra también todo el capital. Las cuotas de intereses siguen la frecuencia desde la primera fecha; no puede ser antes de ella'),
    total: amount
      .optional()
      .describe('Total a devolver en COP; sin él, número de cuotas × valor, salvo que difiera del capital más los intereses de la tasa en menos de un peso por cuota: entonces es ese, y la última cuota absorbe el redondeo. La última cuota es lo que reste: más de cero y menos que el valor de la cuota más un peso por cuota. Nunca menor que el capital ni mayor que $ 9.999.999.999,99'),
    monthlyRate: z
      .number()
      .positive(`La tasa mensual debe ser mayor a 0 y no pasar de ${MAX_MONTHLY_RATE} %`)
      .max(MAX_MONTHLY_RATE, `La tasa mensual debe ser mayor a 0 y no pasar de ${MAX_MONTHLY_RATE} %`)
      .multipleOf(0.01, 'La tasa admite como mucho dos decimales')
      .nullish()
      .describe('Tasa mensual simple en %, solo como dato: con ella se propone la cuota (capital × tasa × días / 30 + capital / cuotas). POS no la compara con el límite legal'),
  }),
  'Plan de cuotas de un préstamo: iguales (número, valor, frecuencia y primera fecha) o solo intereses (valor de los intereses, frecuencia, primera fecha y fecha final)',
);

const paymentMethodRef = z.object({
  id: z.string(),
  name: z.string(),
  type: z.enum(['CASH', 'CARD', 'TRANSFER', 'CREDIT', 'CHECK', 'OTHER']),
});

const loanSchema = component(
  'Loan',
  z.object({
    id: z.string(),
    lender: z.string().describe('Quién prestó'),
    principal: z.number().describe('Capital prestado en COP, sin intereses; sin entrada, el que se debía al anotarlo'),
    loanDate: z.iso.date().describe('Día del préstamo en Colombia (AAAA-MM-DD)'),
    notes: z.string().nullable(),
    disbursement: z
      .object({
        date: z.iso.date().describe('Día en que entró la plata (AAAA-MM-DD, Colombia)'),
        paymentMethod: paymentMethodRef,
        amount: z.number().describe('Plata que entregaron, en COP'),
        deducted: z.number().describe('Lo descontado al desembolsar: el capital menos lo entregado. Cuenta como otros cobros'),
      })
      .nullable()
      .describe('La entrada de dinero; `null` si la plata no pasó por el negocio o el préstamo es anterior a POS'),
    capitalPaid: z.number().describe('Parte de capital de los pagos y abonos'),
    interestPaid: z.number().describe('Suma de los intereses y otros cobros de los pagos'),
    discounted: z.number().describe('Suma de las rebajas del prestamista'),
    outstanding: z.number().describe('Capital pendiente: el capital menos el capital pagado y las rebajas. Se calcula, no se guarda'),
    planCapital: z
      .number()
      .describe('Capital sobre el que se arma un plan: el prestado menos lo que bajaron los pagos, abonos y rebajas anteriores al último abono o rebaja'),
    status: z.enum(['OPEN', 'PAID']).describe('`PAID` cuando el capital pendiente llega a cero'),
    canDelete: z.boolean().describe('Solo se borra sin pagos ni rebajas; un pago que fue todo de intereses también cuenta'),
    plan: z
      .object({
        kind: kindSchema,
        frequency: frequencySchema,
        installments: z.int().describe('Número de cuotas; en solo intereses, las que salen hasta la fecha final'),
        installmentAmount: z.number().describe('Valor de cada cuota en COP'),
        total: z.number().describe('Total a devolver, con intereses; en solo intereses, el capital más los intereses de todas las cuotas'),
        firstDate: z.iso.date().describe('Día de la primera cuota'),
        finalDate: z.iso.date().nullable().describe('Día en que se paga también el capital; `null` en cuotas iguales'),
        monthlyRate: z.number().nullable().describe('Tasa mensual en %, solo como dato'),
        interest: z.number().describe('Intereses del plan: el total menos el capital'),
        installmentCapital: z.number().describe('Capital que POS propone por cuota; en solo intereses, cero'),
        installmentInterest: z.number().describe('Intereses que POS propone por cuota: los del plan repartidos por igual, redondeados al peso; en solo intereses, el valor de la cuota'),
        lastInstallment: z.number().describe('Valor de la última cuota: lo que reste del total'),
        lastDate: z.iso.date().describe('Día de la última cuota'),
        capital: z
          .number()
          .describe('Capital que cubre el plan: el prestado, o el que quedaba cuando un abono o una rebaja lo reemplazó'),
        paid: z
          .number()
          .describe('Lo que suman los pagos de este plan (no los abonos ni los pagos de un plan anterior): cubre las cuotas, primero la más vieja'),
        interestPaid: z.number().describe('Intereses y otros cobros de los pagos de este plan'),
        remaining: z.number().describe('Lo que falta con intereses: lo que queda sin cubrir de las cuotas'),
        overdue: z.number().describe('Lo vencido: lo que falta de las cuotas cuyo día ya terminó en Colombia'),
        nextInstallment: z
          .object({ number: z.int(), dueDate: z.iso.date(), pending: z.number().describe('Lo que le falta') })
          .nullable()
          .describe('La cuota sin cubrir más vieja, aunque esté vencida; `null` si terminaron las cuotas o el préstamo está pagado'),
        nextDue: z
          .object({ number: z.int(), dueDate: z.iso.date(), pending: z.number().describe('Lo que le falta') })
          .nullable()
          .describe('La próxima cuota que no está vencida (la de hoy cuenta): la que muestra la lista. Como en Cuentas por pagar, lo vencido va aparte; `null` si no hay más cuotas por venir'),
      })
      .nullable()
      .describe('Plan de cuotas; `null` sin plan: nunca sale vencido'),
    createdBy: z.object({ id: z.string(), name: z.string() }).describe('Quién lo registró'),
    createdAt: z.iso.datetime(),
  }),
  'Préstamo del negocio: plata que le prestaron y que hay que devolver. No pasa por la caja ni por un turno',
);

const loanPaymentSchema = component(
  'LoanPayment',
  z.object({
    id: z.string(),
    kind: z
      .enum(['PAYMENT', 'PREPAYMENT'])
      .describe('`PAYMENT` pago que cubre cuotas; `PREPAYMENT` abono a capital: todo va a capital y no cubre cuotas'),
    deleteNeedsPlan: z
      .boolean()
      .describe('Solo en un abono: borrarlo pide el plan que queda, porque el plan que empezó ya tiene pagos, hubo otro abono o rebaja después o el plan anterior ya no alcanza para el capital que vuelve a deberse. Si es `false`, borrarlo devuelve el plan anterior'),
    deleteRemovesPlan: z
      .boolean()
      .describe('Solo en un abono hecho sin plan: borrarlo quita el plan que se definió después'),
    paymentDate: z.iso.date().describe('Día del pago en Colombia (AAAA-MM-DD)'),
    amount: z.number().describe('Lo que se pagó en total, en COP'),
    interest: z.number().describe('Intereses y otros cobros (mora, seguro) dentro del pago; nunca más que el monto'),
    capital: z.number().describe('Lo que bajó el capital: el monto menos los intereses'),
    paymentMethod: paymentMethodRef,
    notes: z.string().nullable(),
    receipts: z.array(paymentReceiptSchema).describe('Sus soportes, hasta 3, del primero que se agregó al último'),
    createdBy: z.object({ id: z.string(), name: z.string() }).describe('Quién lo registró'),
    createdAt: z.iso.datetime(),
  }),
  'Pago a un préstamo, separado en capital e intereses. No pasa por la caja ni por un turno',
);

const loanDiscountSchema = component(
  'LoanDiscount',
  z.object({
    id: z.string(),
    discountDate: z.iso.date().describe('Día de la rebaja en Colombia (AAAA-MM-DD)'),
    amount: z.number().describe('Lo que perdonó el prestamista, en COP: baja el capital'),
    reason: z.string().describe('Por qué la perdonó'),
    deleteNeedsPlan: z
      .boolean()
      .describe('Borrarla pide el plan que queda, porque el plan que empezó ya tiene pagos, hubo otro abono o rebaja después o el plan anterior ya no alcanza para el capital que vuelve a deberse. Si es `false`, borrarla devuelve el plan anterior'),
    deleteRemovesPlan: z
      .boolean()
      .describe('Solo en una rebaja hecha sin plan: borrarla quita el plan que se definió después'),
    createdBy: z.object({ id: z.string(), name: z.string() }).describe('Quién la registró'),
    createdAt: z.iso.datetime(),
  }),
  'Rebaja del prestamista: baja el capital, pero no es un pago ni una ganancia',
);

const loanDetailSchema = component(
  'LoanDetail',
  loanSchema.extend({
    receipts: z.array(paymentReceiptSchema).describe('Los soportes del préstamo (pagaré o contrato), hasta 3, del primero que se agregó al último'),
    payments: z.array(loanPaymentSchema).describe('Los pagos y abonos, del más reciente al más viejo'),
    discounts: z.array(loanDiscountSchema).describe('Las rebajas, de la más reciente a la más vieja'),
    installments: z
      .array(
        z.object({
          number: z.int(),
          dueDate: z.iso.date().describe('Día de la cuota'),
          amount: z.number().describe('Valor de la cuota'),
          capital: z.number().describe('Capital que POS propone para la cuota'),
          interest: z.number().describe('Intereses que POS propone para la cuota'),
          pending: z.number().describe('Lo que le falta'),
          pendingInterest: z.number().optional().describe('Solo en solo intereses: lo que falta de sus intereses. Las cuotas de intereses se cubren solo con la parte de intereses de los pagos y la última, además, con el capital pagado'),
          status: z.enum(['PAID', 'OVERDUE', 'UPCOMING']).describe('`PAID` cubierta, `OVERDUE` su día terminó sin cubrirla, `UPCOMING` por venir (incluye la de hoy)'),
        }),
      )
      .describe('Las cuotas del plan, de la primera a la última; vacío sin plan. Con el préstamo pagado, solo las cubiertas'),
  }),
  'Un préstamo con sus pagos',
);

const loanPaymentResult = component(
  'LoanPaymentResult',
  z.object({ payment: loanPaymentSchema, loan: loanSchema }),
  'El pago y cómo quedó el préstamo',
);

const loanAfterPayment = component(
  'LoanPaymentRemoved',
  z.object({ loan: loanSchema }),
  'Pago, abono o rebaja borrado y cómo quedó el préstamo',
);

const interest = money
  .nonnegative('Los intereses no pueden ser negativos')
  .multipleOf(0.01, 'Los intereses admiten como mucho dos decimales');

const recordPaymentRequest = component(
  'RecordLoanPaymentRequest',
  z.strictObject({
    amount: amount.describe('Lo que se paga en total, en COP. La parte de capital (monto menos intereses) no puede superar el capital pendiente'),
    interest: interest
      .optional()
      .describe('Intereses y otros cobros dentro del pago (mora, seguro); sin él, 0. Puede ser todo el pago, pero no más. Para Pagar todo, el monto es el capital pendiente más estos intereses'),
    paymentDate: businessDay.optional().describe('Día del pago (AAAA-MM-DD, hora de Colombia); sin él, hoy. Puede ser pasado, nunca futuro'),
    paymentMethodId: z.uuid().describe('Medio de pago activo de la organización; nunca uno de tipo `CREDIT`'),
    notes: optionalText(500),
    payOff: z
      .boolean()
      .optional()
      .describe('Pagar todo: el pago debe dejar el capital en cero. Si el capital pendiente cambió y ya no lo deja en cero, 409 sin guardar nada'),
  }),
  'Pago nuevo a un préstamo. No pide caja ni turno',
);

const updatePaymentRequest = component(
  'UpdateLoanPaymentRequest',
  z
    .strictObject({
      amount: amount.describe('Monto en COP'),
      interest: interest.describe('Intereses y otros cobros; nunca más que el monto'),
      paymentDate: businessDay.describe('Día del pago (AAAA-MM-DD, hora de Colombia); no puede ser futuro'),
      paymentMethodId: z.uuid().describe('Medio de pago; conserva el anterior aunque ya esté inactivo si no lo cambias'),
      notes: optionalText(500),
    })
    .partial()
    .refine(hasChanges, NO_CHANGES_MESSAGE),
  'Lo que cambia de un pago; lo que no se envía se queda como está',
);

const recordPrepaymentRequest = component(
  'RecordLoanPrepaymentRequest',
  z.strictObject({
    amount: amount.describe('Lo que se abona, en COP: todo va a capital. No puede superar el capital pendiente'),
    paymentDate: businessDay.optional().describe('Día del abono (AAAA-MM-DD, hora de Colombia); sin él, hoy. Nunca futuro'),
    paymentMethodId: z.uuid().describe('Medio de pago activo de la organización; nunca uno de tipo `CREDIT`'),
    notes: optionalText(500),
    plan: planRequest
      .nullish()
      .describe('El plan que queda: reemplaza las cuotas sin cubrir y valida contra el capital que queda. Obligatorio si el préstamo tiene plan; prohibido si el abono deja el capital en cero'),
  }),
  'Abono a capital: no cubre cuotas y, si hay plan, trae el nuevo en la misma transacción',
);

const recordDiscountRequest = component(
  'RecordLoanDiscountRequest',
  z.strictObject({
    amount: amount.describe('Lo que perdonó el prestamista, en COP. No puede superar el capital pendiente'),
    discountDate: businessDay.optional().describe('Día de la rebaja (AAAA-MM-DD, hora de Colombia); sin él, hoy. Nunca futuro'),
    reason: z
      .string()
      .trim()
      .min(1, 'Escribe el motivo de la rebaja')
      .max(MAX_REASON, `El motivo no puede superar ${MAX_REASON} caracteres`)
      .describe('Por qué la perdonó'),
    plan: planRequest
      .nullish()
      .describe('El plan que queda, como en el abono: obligatorio si el préstamo tiene plan; prohibido si la rebaja deja el capital en cero'),
  }),
  'Rebaja del prestamista: baja el capital, no es pago ni ganancia',
);

const undoRequest = component(
  'UndoLoanAdjustmentRequest',
  z.strictObject({
    plan: planRequest
      .nullish()
      .describe('El plan que queda; solo si `deleteNeedsPlan` es `true`. Corrige el plan vigente y conserva sus pagos'),
  }),
  'Lo que pide borrar un abono o una rebaja cuyo plan ya no se puede devolver',
);

const loanDiscountResult = component(
  'LoanDiscountResult',
  z.object({ discount: loanDiscountSchema, loan: loanSchema }),
  'La rebaja y cómo quedó el préstamo',
);

const dueLine = z.object({
  loanId: z.string(),
  lender: z.string(),
  frequency: frequencySchema,
  count: z.int().describe('Cuántas cuotas suman la línea'),
  amount: z.number().describe('Lo que falta de esas cuotas, en COP'),
  installmentAmount: z.number().nullable().describe('Lo que falta de cada una cuando todas son iguales; `null` si difieren (por ejemplo, una pagada a medias)'),
  firstDate: z.iso.date().describe('Día de la primera cuota de la línea'),
  lastDate: z.iso.date().describe('Día de la última cuota de la línea'),
});

const loansSummarySchema = component(
  'LoansSummary',
  z.object({
    outstanding: z.number().describe('Capital que se debe: la suma del capital pendiente de los préstamos abiertos'),
    open: z.int().describe('Cuántos préstamos tienen capital pendiente'),
    paid: z.int().describe('Cuántos ya están pagados'),
    withPlan: z.int().describe('Cuántos préstamos abiertos tienen plan de cuotas; sin ninguno el Panel no muestra la tarjeta'),
    overdue: z
      .object({
        amount: z.number().describe('Lo que falta de las cuotas cuyo día ya terminó, en COP. Sin plan nada sale vencido'),
        count: z.int().describe('Cuántas cuotas'),
        lines: z.array(dueLine).describe('Una línea por préstamo, la de más plata primero'),
      })
      .describe('Lo vencido, con la misma definición de Cuentas por pagar'),
    today: z
      .object({ amount: z.number().describe('Lo que falta de las cuotas de hoy'), count: z.int() })
      .describe('La cuota de hoy (Colombia); ya está dentro de los próximos 7 días'),
    upcoming: z
      .object({
        from: z.iso.date().describe('Hoy en Colombia'),
        to: z.iso.date().describe('Siete días después, incluido'),
        amount: z.number().describe('Lo que falta de las cuotas de `from` a `to`, ambos incluidos, sin lo vencido'),
        count: z.int(),
        lines: z.array(dueLine).describe('Una línea por préstamo: las cuotas diarias se agrupan con cuántas son y cuánto suman'),
      })
      .describe('Los próximos 7 días, con la misma ventana de Cuentas por pagar'),
  }),
  'Cuánto capital se debe y qué está vencido, es de hoy o vence en los próximos 7 días. Una sola cuenta para la lista y el Panel',
);

const loanList = component(
  'LoanList',
  z.object({
    summary: loansSummarySchema,
    data: z
      .array(loanSchema)
      .describe('Primero los abiertos con algo vencido (el que más debe vencido primero), luego los demás abiertos y al final los pagados; en cada grupo, del más reciente al más antiguo'),
  }),
  'Los préstamos de la organización con el capital que se debe',
);

const recordRequest = component(
  'RecordLoanRequest',
  z.strictObject({
    lender: lender.describe('Quién prestó; usa el mismo nombre que ya sugiere `GET /loans/lenders`'),
    principal: amount.describe('Capital prestado en COP, sin intereses; sin entrada, el capital que se debe hoy'),
    loanDate: businessDay.optional().describe('Día del préstamo (AAAA-MM-DD, hora de Colombia); sin él, hoy. No puede ser futuro'),
    notes: optionalText(500),
    disbursement: disbursementRequest.nullish().describe('Si la plata entró al negocio; `null` o sin él, no hay entrada de dinero'),
    plan: planRequest.nullish().describe('Plan de cuotas, iguales o solo intereses; `null` o sin él, sin plan'),
  }),
  'Préstamo nuevo. No pide caja ni turno',
);

const updateRequest = component(
  'UpdateLoanRequest',
  z
    .strictObject({
      lender: lender.describe('Quién prestó'),
      principal: amount.describe('Capital en COP; no puede quedar por debajo de la plata entregada ni de lo ya pagado y rebajado'),
      loanDate: businessDay.describe('Día del préstamo (AAAA-MM-DD, hora de Colombia); no puede ser futuro'),
      notes: optionalText(500),
      disbursement: disbursementRequest
        .nullable()
        .describe('La entrada completa, que reemplaza la anterior; `null` la quita. Conserva su medio de pago aunque ya esté inactivo si no lo cambias'),
    })
    .partial()
    .refine(hasChanges, NO_CHANGES_MESSAGE),
  'Lo que cambia de un préstamo; lo que no se envía se queda como está',
);

const lenderSuggestion = component(
  'LenderSuggestions',
  z.object({
    data: z.array(
      z.object({
        name: z.string().describe('Nombre como se escribió'),
        loans: z.int().describe('Cuántos préstamos tiene con ese nombre'),
      }),
    ),
  }),
  'Prestamistas ya usados, primero los de más préstamos (como mucho 10)',
);

const lenderQuery = z.object({
  q: z.string().trim().max(MAX_LENDER).optional().describe('Parte del nombre, sin importar tildes ni mayúsculas'),
});

const loanParams = z.object({ id: z.uuid().describe('Identificador del préstamo') });
const paymentParams = loanParams.extend({ paymentId: z.uuid().describe('Identificador del pago') });
const discountParams = loanParams.extend({ discountId: z.uuid().describe('Identificador de la rebaja') });

const loanRemoved = component('LoanRemoved', z.object({ id: z.string() }), 'Préstamo borrado');

const toLoan = (loan: LoanView): z.output<typeof loanSchema> => ({ ...loan, createdAt: loan.createdAt.toISOString() });
const toPayment = (payment: LoanPaymentView, receiptUrl: ReceiptUrl): z.output<typeof loanPaymentSchema> => ({
  ...payment,
  receipts: toPaymentReceipts(payment.receipts, receiptUrl),
  createdAt: payment.createdAt.toISOString(),
});
const toDiscount = (discount: LoanDiscountView): z.output<typeof loanDiscountSchema> => ({
  ...discount,
  createdAt: discount.createdAt.toISOString(),
});
const toDetail = (loan: LoanDetail, receiptUrl: ReceiptUrl): z.output<typeof loanDetailSchema> => ({
  ...toLoan(loan),
  receipts: toPaymentReceipts(loan.receipts, receiptUrl),
  payments: loan.payments.map((payment) => toPayment(payment, receiptUrl)),
  discounts: loan.discounts.map(toDiscount),
  installments: loan.installments,
});

const loanReceipts = component(
  'LoanReceipts',
  z.object({ receipts: z.array(paymentReceiptSchema).describe('Los soportes que quedan, del primero al último') }),
);
const attachRequest = component(
  'AttachLoanReceipt',
  z.strictObject({ key: z.string().min(1).max(512).describe('La clave que devolvió `POST /payment-receipts`') }),
);
const receiptParams = loanParams.extend({ receiptId: z.uuid().describe('Identificador del soporte') });
const paymentReceiptParams = paymentParams.extend({ receiptId: z.uuid().describe('Identificador del soporte') });

export interface LoanRoutesOptions {
  storage: ImageStorage | null;
  receiptUrl: ReceiptUrl;
}

const TAG = 'Préstamos';
const OWNER = { roles: ['OWNER'] } as const;

export const createLoanRoutes = (actors: ActorResolver, options: LoanRoutesOptions) => {
  const { receiptUrl } = options;
  const storageOrFail = () => {
    if (!options.storage) throw new UnavailableError('El almacenamiento de imágenes no está configurado');
    return options.storage;
  };
  const discard = async (key: string | null) => {
    if (key && options.storage) await options.storage.delete(key).catch(() => undefined);
  };
  return [
  defineRoute({
    method: 'get',
    path: '/loans',
    operationId: 'listLoans',
    tag: TAG,
    summary:
      'Préstamos del negocio con el capital que se debe: primero los abiertos y después los pagados. Solo el propietario',
    access: 'session',
    responses: { 200: { description: 'Los préstamos', schema: loanList } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const loans = await listLoans(prisma, actor);
    return { status: 200, body: { summary: loans.summary, data: loans.data.map(toLoan) } };
  }),
  defineRoute({
    method: 'get',
    path: '/loans/summary',
    operationId: 'getLoansSummary',
    tag: TAG,
    summary:
      'El mismo resumen de `GET /loans` sin la lista: capital que se debe, vencido, cuota de hoy y próximos 7 días. Es lo que muestra la tarjeta del Panel. Solo el propietario',
    access: 'session',
    responses: { 200: { description: 'El resumen', schema: loansSummarySchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    return { status: 200, body: await getLoansSummary(prisma, actor) };
  }),
  defineRoute({
    method: 'get',
    path: '/loans/lenders',
    operationId: 'suggestLenders',
    tag: TAG,
    summary: 'Prestamistas que ya usó el negocio, para no escribir el mismo nombre de dos formas. Solo el propietario',
    access: 'session',
    query: lenderQuery,
    responses: { 200: { description: 'Las sugerencias', schema: lenderSuggestion } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { q } = validate(lenderQuery, req.query);
    return { status: 200, body: { data: await suggestLenders(prisma, actor, q) } };
  }),
  defineRoute({
    method: 'post',
    path: '/loans',
    operationId: 'recordLoan',
    tag: TAG,
    summary:
      'Registrar un préstamo, con o sin entrada de dinero y con o sin plan de cuotas. No pasa por la caja ni pide turno; queda en la Bitácora. 422 con fecha futura, entrada anterior al préstamo, plata entregada mayor que el capital medio de pago inactivo o de tipo crédito, o un plan que devuelve menos que el capital, con más de 400 cuotas o con la primera antes del préstamo. Solo el propietario',
    access: 'session',
    body: recordRequest,
    idempotent: true,
    responses: { 201: { description: 'El préstamo registrado', schema: loanSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const key = idempotencyKeyOf(req);
    const input = validate(recordRequest, req.body);
    return runIdempotent(prisma, actor, { key, operation: 'recordLoan', payload: input }, async (tx) => ({
      status: 201 as const,
      body: toLoan(await recordLoan(tx, actor, input)),
    }));
  }),
  defineRoute({
    method: 'get',
    path: '/loans/:id',
    operationId: 'getLoan',
    tag: TAG,
    summary: 'Un préstamo con su capital pendiente y sus pagos. 404 si fue borrado o es de otra organización. Solo el propietario',
    access: 'session',
    params: loanParams,
    responses: { 200: { description: 'El préstamo', schema: loanDetailSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { id } = validate(loanParams, req.params);
    return { status: 200, body: toDetail(await getLoan(prisma, actor, id), receiptUrl) };
  }),
  defineRoute({
    method: 'patch',
    path: '/loans/:id',
    operationId: 'updateLoan',
    tag: TAG,
    summary:
      'Corregir un préstamo en cualquier momento: prestamista, capital, fecha, nota o entrada. Las mismas reglas de registrar, solo sobre lo que cambia. Queda en la Bitácora con lo que cambió. Sin Idempotency-Key: repetirlo deja lo mismo. 404 si fue borrado o es de otra organización. Solo el propietario',
    access: 'session',
    params: loanParams,
    body: updateRequest,
    responses: { 200: { description: 'El préstamo como quedó', schema: loanSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { id } = validate(loanParams, req.params);
    const changes = validate(updateRequest, req.body);
    return { status: 200, body: toLoan(await prisma.$transaction((tx) => updateLoan(tx, actor, id, changes))) };
  }),
  defineRoute({
    method: 'delete',
    path: '/loans/:id',
    operationId: 'deleteLoan',
    tag: TAG,
    summary:
      'Borrar un préstamo sin pagos ni rebajas (borrado lógico): deja de verse, y el registro queda en la base y en la Bitácora. 409 si tiene pagos o rebajas. Sin Idempotency-Key: repetirlo responde 404 sin tocar nada. Solo el propietario',
    access: 'session',
    params: loanParams,
    problems: [409],
    responses: { 200: { description: 'El préstamo borrado', schema: loanRemoved } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { id } = validate(loanParams, req.params);
    await prisma.$transaction((tx) => deleteLoan(tx, actor, id));
    return { status: 200, body: { id } };
  }),
  defineRoute({
    method: 'post',
    path: '/loans/:id/plan',
    operationId: 'setLoanPlan',
    tag: TAG,
    summary:
      'Definir o corregir el plan de cuotas de un préstamo, iguales o solo intereses (valor de los intereses, frecuencia, primera fecha y fecha final, que cobra también el capital). Lleva además, como dato, la tasa. Corregir cambia el plan vigente y conserva los pagos, que cubren las cuotas desde la más vieja. Queda en la Bitácora con el plan anterior y el nuevo. 422 si devuelve menos que el capital, con más de 400 cuotas, si el total no cuadra con las cuotas o con la primera antes del préstamo. Sin Idempotency-Key: repetirlo deja el mismo plan. Solo el propietario',
    access: 'session',
    params: loanParams,
    body: planRequest,
    responses: { 200: { description: 'El préstamo con su plan', schema: loanSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { id } = validate(loanParams, req.params);
    const input = validate(planRequest, req.body);
    return { status: 200, body: toLoan(await prisma.$transaction((tx) => setLoanPlan(tx, actor, id, input))) };
  }),
  defineRoute({
    method: 'delete',
    path: '/loans/:id/plan',
    operationId: 'removeLoanPlan',
    tag: TAG,
    summary:
      'Quitar el plan de cuotas de un préstamo: los pagos se conservan y el préstamo nunca sale vencido. Queda en la Bitácora; sin plan no cambia nada. Solo el propietario',
    access: 'session',
    params: loanParams,
    responses: { 200: { description: 'El préstamo sin plan', schema: loanSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { id } = validate(loanParams, req.params);
    return { status: 200, body: toLoan(await prisma.$transaction((tx) => removeLoanPlan(tx, actor, id))) };
  }),
  defineRoute({
    method: 'post',
    path: '/loans/:id/payments',
    operationId: 'recordLoanPayment',
    tag: TAG,
    summary:
      'Registrar un pago a un préstamo con cuánto fue de intereses y otros cobros; el resto baja el capital. Si el capital llega a cero, el préstamo queda pagado. No pasa por la caja ni pide turno; queda en la Bitácora. 422 si la parte de capital supera el capital pendiente (también con dos pagos a la vez), si los intereses superan el monto, con fecha futura o con medio inactivo o de tipo crédito. 409 si es Pagar todo (`payOff`) y el capital pendiente ya no es el que el pago deja en cero. 404 si el préstamo fue borrado o es de otra organización. Solo el propietario',
    access: 'session',
    params: loanParams,
    body: recordPaymentRequest,
    idempotent: true,
    problems: [409],
    responses: { 201: { description: 'El pago y el préstamo', schema: loanPaymentResult } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const key = idempotencyKeyOf(req);
    const { id } = validate(loanParams, req.params);
    const input = validate(recordPaymentRequest, req.body);
    return runIdempotent(prisma, actor, { key, operation: 'recordLoanPayment', payload: { id, ...input } }, async (tx) => {
      const result = await recordLoanPayment(tx, actor, id, input);
      return { status: 201 as const, body: { payment: toPayment(result.payment, receiptUrl), loan: toLoan(result.loan) } };
    });
  }),
  defineRoute({
    method: 'patch',
    path: '/loans/:id/payments/:paymentId',
    operationId: 'updateLoanPayment',
    tag: TAG,
    summary:
      'Corregir un pago en cualquier momento: monto, intereses, fecha, medio o nota. Las reglas de registrar se aplican solo a lo que cambia; el préstamo vuelve a estar pendiente si el capital deja de estar en cero. Queda en la Bitácora con lo que cambió. Sin Idempotency-Key. 404 si el pago está borrado, es de otro préstamo o de otra organización. Solo el propietario',
    access: 'session',
    params: paymentParams,
    body: updatePaymentRequest,
    responses: { 200: { description: 'El pago y el préstamo', schema: loanPaymentResult } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { id, paymentId } = validate(paymentParams, req.params);
    const changes = validate(updatePaymentRequest, req.body);
    const result = await prisma.$transaction((tx) => updateLoanPayment(tx, actor, id, paymentId, changes));
    return { status: 200, body: { payment: toPayment(result.payment, receiptUrl), loan: toLoan(result.loan) } };
  }),
  defineRoute({
    method: 'delete',
    path: '/loans/:id/payments/:paymentId',
    operationId: 'deleteLoanPayment',
    tag: TAG,
    summary:
      'Borrar un pago o un abono (borrado lógico): su capital vuelve a deberse y, si el préstamo estaba pagado, vuelve a estar pendiente. Un abono que reemplazó el plan lo devuelve si el plan nuevo no tiene pagos y el anterior alcanza para el capital; si no (`deleteNeedsPlan`), pide en el cuerpo el plan que queda (422 sin él) y corrige con él el plan vigente. Queda en la Bitácora. Sin Idempotency-Key: repetirlo responde 404. Solo el propietario',
    access: 'session',
    params: paymentParams,
    body: undoRequest,
    bodyOptional: true,
    responses: { 200: { description: 'El préstamo como quedó', schema: loanAfterPayment } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { id, paymentId } = validate(paymentParams, req.params);
    const input = validate(undoRequest, req.body ?? {});
    const loan = await prisma.$transaction((tx) => deleteLoanPayment(tx, actor, id, paymentId, input));
    return { status: 200, body: { loan: toLoan(loan) } };
  }),
  defineRoute({
    method: 'post',
    path: '/loans/:id/prepayments',
    operationId: 'recordLoanPrepayment',
    tag: TAG,
    summary:
      'Abonar a capital: todo el monto baja el capital, cuenta como pago (sale en Entradas y salidas de dinero) y no cubre cuotas. Si el préstamo tiene plan, trae el plan que queda, que reemplaza las cuotas sin cubrir: los pagos anteriores quedan con el plan anterior. Si el capital llega a cero, no lleva plan y el préstamo queda pagado. No pasa por la caja ni pide turno; queda en la Bitácora con el plan anterior y el nuevo. 422 si supera el capital pendiente (también con dos a la vez), con fecha futura, medio inactivo o de tipo crédito, o si falta o sobra el plan. 404 si el préstamo fue borrado o es de otra organización. Solo el propietario',
    access: 'session',
    params: loanParams,
    body: recordPrepaymentRequest,
    idempotent: true,
    responses: { 201: { description: 'El abono y el préstamo', schema: loanPaymentResult } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const key = idempotencyKeyOf(req);
    const { id } = validate(loanParams, req.params);
    const input = validate(recordPrepaymentRequest, req.body);
    return runIdempotent(prisma, actor, { key, operation: 'recordLoanPrepayment', payload: { id, ...input } }, async (tx) => {
      const result = await recordLoanPrepayment(tx, actor, id, input);
      return { status: 201 as const, body: { payment: toPayment(result.payment, receiptUrl), loan: toLoan(result.loan) } };
    });
  }),
  defineRoute({
    method: 'post',
    path: '/loans/:id/discounts',
    operationId: 'recordLoanDiscount',
    tag: TAG,
    summary:
      'Anotar una rebaja del prestamista: baja el capital, pero no es un pago (no sale en Entradas y salidas de dinero) ni una ganancia. Con plan, trae el plan que queda, como el abono. Si el capital llega a cero, el préstamo queda pagado. Un préstamo con rebajas no se borra. Queda en la Bitácora. 422 sin motivo, si supera el capital pendiente, con fecha futura o si falta o sobra el plan. 404 si el préstamo fue borrado o es de otra organización. Solo el propietario',
    access: 'session',
    params: loanParams,
    body: recordDiscountRequest,
    idempotent: true,
    responses: { 201: { description: 'La rebaja y el préstamo', schema: loanDiscountResult } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const key = idempotencyKeyOf(req);
    const { id } = validate(loanParams, req.params);
    const input = validate(recordDiscountRequest, req.body);
    return runIdempotent(prisma, actor, { key, operation: 'recordLoanDiscount', payload: { id, ...input } }, async (tx) => {
      const result = await recordLoanDiscount(tx, actor, id, input);
      return { status: 201 as const, body: { discount: toDiscount(result.discount), loan: toLoan(result.loan) } };
    });
  }),
  defineRoute({
    method: 'delete',
    path: '/loans/:id/discounts/:discountId',
    operationId: 'deleteLoanDiscount',
    tag: TAG,
    summary:
      'Borrar una rebaja (borrado lógico): su capital vuelve a deberse. Devuelve el plan anterior si el plan que empezó no tiene pagos y el anterior alcanza para el capital; si no (`deleteNeedsPlan`), pide en el cuerpo el plan que queda (422 sin él). Queda en la Bitácora. Sin Idempotency-Key: repetirlo responde 404. Solo el propietario',
    access: 'session',
    params: discountParams,
    body: undoRequest,
    bodyOptional: true,
    responses: { 200: { description: 'El préstamo como quedó', schema: loanAfterPayment } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { id, discountId } = validate(discountParams, req.params);
    const input = validate(undoRequest, req.body ?? {});
    const loan = await prisma.$transaction((tx) => deleteLoanDiscount(tx, actor, id, discountId, input));
    return { status: 200, body: { loan: toLoan(loan) } };
  }),
  defineRoute({
    method: 'post',
    path: '/loans/:id/receipts',
    operationId: 'attachLoanReceipt',
    tag: TAG,
    summary: `Asociar al préstamo la foto del pagaré o contrato ya subida con \`POST /payment-receipts\`. Repetirla no la duplica: responde 200 con lo mismo. ${MAX_RECEIPTS_PER_LOAN} soportes como máximo (409), también con dos a la vez. 422 si la foto no se subió, no es de un soporte de esta organización o ya está en otro soporte; 404 si el préstamo fue borrado o es de otra organización. Queda en la Bitácora sin la foto ni su dirección. Sin Idempotency-Key. Solo el propietario`,
    access: 'session',
    params: loanParams,
    body: attachRequest,
    problems: [409],
    responses: {
      201: { description: 'La foto quedó en el préstamo', schema: loanReceipts },
      200: { description: 'La foto ya estaba en el préstamo', schema: loanReceipts },
    },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const storage = storageOrFail();
    const { id } = validate(loanParams, req.params);
    const { key } = validate(attachRequest, req.body);
    const change = await prisma.$transaction((tx) => addLoanReceipt(tx, actor, id, key, storage));
    return { status: change.added ? 201 : 200, body: { receipts: toPaymentReceipts(change.receipts, receiptUrl) } };
  }),
  defineRoute({
    method: 'delete',
    path: '/loans/:id/receipts/:receiptId',
    operationId: 'removeLoanReceipt',
    tag: TAG,
    summary:
      'Quitar una foto del préstamo. Cuando ningún préstamo ni pago la tiene, se borra el archivo. El préstamo no cambia. Queda en la Bitácora sin la foto ni su dirección. 404 si el préstamo o la foto no están. Solo el propietario',
    access: 'session',
    params: receiptParams,
    problems: [404],
    responses: { 200: { description: 'Los soportes que le quedan al préstamo', schema: loanReceipts } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { id, receiptId } = validate(receiptParams, req.params);
    const removal = await prisma.$transaction((tx) => removeLoanReceipt(tx, actor, id, receiptId));
    await discard(removal.unusedKey);
    return { status: 200, body: { receipts: toPaymentReceipts(removal.receipts, receiptUrl) } };
  }),
  defineRoute({
    method: 'post',
    path: '/loans/:id/payments/:paymentId/receipts',
    operationId: 'attachLoanPaymentReceipt',
    tag: TAG,
    summary: `Asociar a un pago del préstamo la foto del recibo firmado ya subida con \`POST /payment-receipts\`. Repetirla no la duplica: responde 200 con lo mismo. ${MAX_RECEIPTS_PER_LOAN} soportes como máximo por pago (409), también con dos a la vez. 422 si la foto no se subió, no es de un soporte de esta organización o ya está en otro soporte; 404 si el pago fue borrado, no es de ese préstamo o es de otra organización. El pago y el capital no cambian. Queda en la Bitácora sin la foto ni su dirección. Sin Idempotency-Key. Solo el propietario`,
    access: 'session',
    params: paymentParams,
    body: attachRequest,
    problems: [409],
    responses: {
      201: { description: 'La foto quedó en el pago', schema: loanReceipts },
      200: { description: 'La foto ya estaba en el pago', schema: loanReceipts },
    },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const storage = storageOrFail();
    const { id, paymentId } = validate(paymentParams, req.params);
    const { key } = validate(attachRequest, req.body);
    const change = await prisma.$transaction((tx) => addLoanPaymentReceipt(tx, actor, id, paymentId, key, storage));
    return { status: change.added ? 201 : 200, body: { receipts: toPaymentReceipts(change.receipts, receiptUrl) } };
  }),
  defineRoute({
    method: 'delete',
    path: '/loans/:id/payments/:paymentId/receipts/:receiptId',
    operationId: 'removeLoanPaymentReceipt',
    tag: TAG,
    summary:
      'Quitar una foto de un pago del préstamo. Cuando ningún préstamo ni pago la tiene, se borra el archivo. El pago no cambia. Queda en la Bitácora sin la foto ni su dirección. 404 si el pago o la foto no están. Solo el propietario',
    access: 'session',
    params: paymentReceiptParams,
    problems: [404],
    responses: { 200: { description: 'Los soportes que le quedan al pago', schema: loanReceipts } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { id, paymentId, receiptId } = validate(paymentReceiptParams, req.params);
    const removal = await prisma.$transaction((tx) => removeLoanPaymentReceipt(tx, actor, id, paymentId, receiptId));
    await discard(removal.unusedKey);
    return { status: 200, body: { receipts: toPaymentReceipts(removal.receipts, receiptUrl) } };
  }),
  ];
};
