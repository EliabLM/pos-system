import { fromNodeHeaders } from 'better-auth/node';
import { z } from 'zod';
import type { ActorResolver } from '@pos/core/actor';
import { prisma } from '@pos/core/db';
import { runIdempotent } from '@pos/core/idempotency';
import {
  deleteLoan,
  getLoan,
  listLoans,
  MAX_LENDER,
  recordLoan,
  suggestLenders,
  updateLoan,
  type LoanDetail,
  type LoanPaymentView,
  type LoanView,
} from '@pos/core/loans';
import { deleteLoanPayment, recordLoanPayment, updateLoanPayment } from '@pos/core/loan-payments';
import {
  MAX_RECEIPTS_PER_LOAN,
  addLoanPaymentReceipt,
  addLoanReceipt,
  removeLoanPaymentReceipt,
  removeLoanReceipt,
} from '@pos/core/loan-receipts';
import type { ImageStorage } from '@pos/core/images';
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
    status: z.enum(['OPEN', 'PAID']).describe('`PAID` cuando el capital pendiente llega a cero'),
    canDelete: z.boolean().describe('Solo se borra sin pagos ni rebajas; un pago que fue todo de intereses también cuenta'),
    createdBy: z.object({ id: z.string(), name: z.string() }).describe('Quién lo registró'),
    createdAt: z.iso.datetime(),
  }),
  'Préstamo del negocio: plata que le prestaron y que hay que devolver. No pasa por la caja ni por un turno',
);

const loanPaymentSchema = component(
  'LoanPayment',
  z.object({
    id: z.string(),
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

const loanDetailSchema = component(
  'LoanDetail',
  loanSchema.extend({
    receipts: z.array(paymentReceiptSchema).describe('Los soportes del préstamo (pagaré o contrato), hasta 3, del primero que se agregó al último'),
    payments: z.array(loanPaymentSchema).describe('Los pagos, del más reciente al más viejo'),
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
  'Pago borrado y cómo quedó el préstamo',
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

const loanList = component(
  'LoanList',
  z.object({
    summary: z.object({
      outstanding: z.number().describe('Capital que se debe: la suma del capital pendiente de los préstamos abiertos'),
      open: z.int().describe('Cuántos préstamos tienen capital pendiente'),
      paid: z.int().describe('Cuántos ya están pagados'),
    }),
    data: z.array(loanSchema).describe('Primero los abiertos y después los pagados; en cada grupo, del más reciente al más antiguo'),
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

const loanRemoved = component('LoanRemoved', z.object({ id: z.string() }), 'Préstamo borrado');

const toLoan = (loan: LoanView): z.output<typeof loanSchema> => ({ ...loan, createdAt: loan.createdAt.toISOString() });
const toPayment = (payment: LoanPaymentView, receiptUrl: ReceiptUrl): z.output<typeof loanPaymentSchema> => ({
  ...payment,
  receipts: toPaymentReceipts(payment.receipts, receiptUrl),
  createdAt: payment.createdAt.toISOString(),
});
const toDetail = (loan: LoanDetail, receiptUrl: ReceiptUrl): z.output<typeof loanDetailSchema> => ({
  ...toLoan(loan),
  receipts: toPaymentReceipts(loan.receipts, receiptUrl),
  payments: loan.payments.map((payment) => toPayment(payment, receiptUrl)),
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
      'Registrar un préstamo, con o sin entrada de dinero. No pasa por la caja ni pide turno; queda en la Bitácora. 422 con fecha futura, entrada anterior al préstamo, plata entregada mayor que el capital o medio de pago inactivo o de tipo crédito. Solo el propietario',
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
      'Borrar un préstamo sin pagos ni rebajas (borrado lógico): deja de verse, y el registro queda en la base y en la Bitácora. 409 si tiene pagos. Sin Idempotency-Key: repetirlo responde 404 sin tocar nada. Solo el propietario',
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
      'Borrar un pago (borrado lógico): su capital vuelve a deberse y, si el préstamo estaba pagado, vuelve a estar pendiente. Queda en la Bitácora. Sin Idempotency-Key: repetirlo responde 404. Solo el propietario',
    access: 'session',
    params: paymentParams,
    responses: { 200: { description: 'El préstamo como quedó', schema: loanAfterPayment } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { id, paymentId } = validate(paymentParams, req.params);
    const loan = await prisma.$transaction((tx) => deleteLoanPayment(tx, actor, id, paymentId));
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
