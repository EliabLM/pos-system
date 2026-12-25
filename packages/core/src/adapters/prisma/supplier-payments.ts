import type { PaymentType, PurchaseStatus } from '../../generated/prisma/enums.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { businessDayKey, isBusinessDay } from '../../domain/business-day.js';
import { RuleError } from '../../domain/errors.js';
import { assertOwner } from '../../domain/owner-only.js';
import { discountedCentsOf, paidCentsOf, payableCents, toCents } from '../../domain/purchase-payable.js';
import { AMOUNT_DECIMALS_MESSAGE, AMOUNT_MESSAGE, AMOUNT_TOO_LARGE_MESSAGE, amountInCents } from '../../domain/money-amount.js';
import { audit, auditChanges } from './audit.js';
import { receiptsOfPayments, type PaymentReceiptRef } from './payment-receipts.js';

const PURCHASE_NOT_FOUND_MESSAGE = 'Compra no encontrada';
export const FUTURE_DATE_MESSAGE = 'La fecha del pago no puede ser futura';
export const INVALID_DATE_MESSAGE = 'La fecha del pago no es válida';
export const CREDIT_MESSAGE = 'Un pago a proveedor no se hace a crédito';
export const PAYMENT_METHOD_MESSAGE = 'El medio de pago no existe o está inactivo';
export const CANCELLED_MESSAGE = 'No se puede pagar una compra cancelada';
export const NO_PAYMENT_DATA_MESSAGE =
  'Esta compra se recibió antes de registrar pagos en POS y no tiene datos de pago: no admite pagos';
export const PAYMENT_NOT_FOUND_MESSAGE = 'El pago no existe';
export const NO_CHANGES_MESSAGE = 'Envía lo que quieres cambiar';
export const HAS_PAYMENTS_CANCEL_MESSAGE = 'La compra tiene pagos registrados. Para cancelarla, primero borra sus pagos';
export { AMOUNT_DECIMALS_MESSAGE, AMOUNT_MESSAGE, AMOUNT_TOO_LARGE_MESSAGE };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const pesos = (cents: number) => `$ ${(cents / 100).toLocaleString('es-CO')}`;
const overBalanceMessage = (cents: number) => `El pago supera el saldo por pagar de la compra: ${pesos(cents)}`;
const overAdvanceMessage = (cents: number) => `El anticipo supera lo que falta por pagar de la compra: ${pesos(cents)}`;

export interface NewSupplierPayment {
  paymentDate?: string | undefined;
  amount: number;
  paymentMethodId: string;
  notes?: string | null | undefined;
}

export interface SupplierPaymentView {
  id: string;
  paymentDate: string;
  amount: number;
  paymentMethod: { id: string; name: string; type: PaymentType };
  notes: string | null;
  createdBy: { id: string; name: string };
  createdAt: Date;
  receipts: PaymentReceiptRef[];
}

export const supplierPaymentSelect = {
  id: true,
  paymentDate: true,
  amount: true,
  notes: true,
  createdAt: true,
  paymentMethod: { select: { id: true, name: true, type: true } },
  createdBy: { select: { id: true, name: true } },
} satisfies Prisma.SupplierPaymentSelect;

export const livePayments = {
  where: { isDeleted: false },
  select: supplierPaymentSelect,
  orderBy: [{ paymentDate: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
} satisfies Prisma.Purchase$paymentsArgs;

type SupplierPaymentRow = Prisma.SupplierPaymentGetPayload<{ select: typeof supplierPaymentSelect }>;

const dayOf = (date: Date) => date.toISOString().slice(0, 10);
const dateOf = (day: string) => new Date(`${day}T00:00:00.000Z`);

export const toSupplierPaymentView = (row: SupplierPaymentRow, receipts: PaymentReceiptRef[] = []): SupplierPaymentView => ({
  id: row.id,
  paymentDate: dayOf(row.paymentDate),
  amount: row.amount.toNumber(),
  paymentMethod: row.paymentMethod,
  notes: row.notes,
  createdBy: row.createdBy,
  createdAt: row.createdAt,
  receipts,
});

export function paymentDay(value: string | undefined, now: Date): string {
  const today = businessDayKey(now);
  if (value === undefined) return today;
  if (!isBusinessDay(value) || dayOf(dateOf(value)) !== value) throw new RuleError('INVALID', INVALID_DATE_MESSAGE);
  if (value > today) throw new RuleError('INVALID', FUTURE_DATE_MESSAGE);
  return value;
}

export async function assertPayableMethod(tx: Prisma.TransactionClient, organizationId: string, id: string): Promise<void> {
  const method = await tx.paymentMethod.findFirst({
    where: { id, organizationId, isDeleted: false, isActive: true },
    select: { type: true },
  });
  if (!method) throw new RuleError('INVALID', PAYMENT_METHOD_MESSAGE);
  if (method.type === 'CREDIT') throw new RuleError('INVALID', CREDIT_MESSAGE);
}

export async function lockPayablePurchase(tx: Prisma.TransactionClient, organizationId: string, id: string) {
  if (!UUID.test(id)) throw new RuleError('NOT_FOUND', PURCHASE_NOT_FOUND_MESSAGE);
  const [row] = await tx.$queryRaw<
    {
      id: string;
      supplier_id: string;
      purchase_number: string;
      status: PurchaseStatus;
      total: { toString(): string };
      payments_tracked: boolean;
    }[]
  >`
    SELECT id::text AS id, supplier_id::text AS supplier_id, purchase_number, status, total, payments_tracked FROM purchases
    WHERE id = ${id}::uuid AND organization_id = ${organizationId}::uuid AND is_deleted = false
    FOR UPDATE`;
  if (!row) throw new RuleError('NOT_FOUND', PURCHASE_NOT_FOUND_MESSAGE);
  const payments = await tx.supplierPayment.findMany({
    where: { purchaseId: row.id, isDeleted: false },
    select: { amount: true },
  });
  const discounts = await tx.supplierDiscount.findMany({
    where: { purchaseId: row.id, isDeleted: false },
    select: { amount: true },
  });
  const paidCents = paidCentsOf({ payments });
  const discountedCents = discountedCentsOf({ discounts });
  return { ...row, paidCents, discountedCents, settledCents: paidCents + discountedCents };
}

export async function recordPurchasePayment(
  tx: Prisma.TransactionClient,
  actor: Actor,
  purchaseId: string,
  input: NewSupplierPayment,
  now: Date = new Date(),
): Promise<SupplierPaymentView> {
  assertOwner(actor);
  const { organizationId } = actor;
  const paymentDate = paymentDay(input.paymentDate, now);
  const cents = amountInCents(input.amount);

  await assertPayableMethod(tx, organizationId, input.paymentMethodId);

  const purchase = await lockPayablePurchase(tx, organizationId, purchaseId);
  if (purchase.status === 'CANCELLED') throw new RuleError('CONFLICT', CANCELLED_MESSAGE);
  const payable = payableCents(
    { status: purchase.status, total: purchase.total, paymentsTracked: purchase.payments_tracked },
    purchase.settledCents,
  );
  if (payable === null) throw new RuleError('CONFLICT', NO_PAYMENT_DATA_MESSAGE);
  if (cents > payable) {
    throw new RuleError('INVALID', purchase.status === 'PENDING' ? overAdvanceMessage(payable) : overBalanceMessage(payable));
  }

  const notes = input.notes?.trim() || null;
  const row = await tx.supplierPayment.create({
    data: {
      organizationId,
      supplierId: purchase.supplier_id,
      purchaseId: purchase.id,
      paymentDate: dateOf(paymentDate),
      amount: cents / 100,
      paymentMethodId: input.paymentMethodId,
      notes,
      createdById: actor.userId,
    },
    select: supplierPaymentSelect,
  });
  await audit(tx, actor, 'supplier_payment.created', {
    targetType: 'supplier_payment',
    targetId: row.id,
    newValues: {
      purchaseId: purchase.id,
      purchaseNumber: purchase.purchase_number,
      supplierId: purchase.supplier_id,
      paymentDate,
      amount: cents / 100,
      paymentMethodId: input.paymentMethodId,
      notes,
    },
  });
  return toSupplierPaymentView(row);
}

export interface SupplierPaymentChanges {
  paymentDate?: string | undefined;
  amount?: number | undefined;
  paymentMethodId?: string | undefined;
  notes?: string | null | undefined;
}

async function lockPayment(tx: Prisma.TransactionClient, organizationId: string, purchaseId: string, paymentId: string) {
  const purchase = await lockPayablePurchase(tx, organizationId, purchaseId);
  if (!UUID.test(paymentId)) throw new RuleError('NOT_FOUND', PAYMENT_NOT_FOUND_MESSAGE);
  const payment = await tx.supplierPayment.findFirst({
    where: { id: paymentId, purchaseId: purchase.id, organizationId, isDeleted: false },
    select: { ...supplierPaymentSelect, paymentMethodId: true, allocationId: true },
  });
  if (!payment) throw new RuleError('NOT_FOUND', PAYMENT_NOT_FOUND_MESSAGE);
  return { purchase, payment };
}

export async function updatePurchasePayment(
  tx: Prisma.TransactionClient,
  actor: Actor,
  purchaseId: string,
  paymentId: string,
  changes: SupplierPaymentChanges,
  now: Date = new Date(),
): Promise<SupplierPaymentView> {
  assertOwner(actor);
  const { organizationId } = actor;
  if (Object.values(changes).every((value) => value === undefined)) throw new RuleError('INVALID', NO_CHANGES_MESSAGE);
  const { purchase, payment } = await lockPayment(tx, organizationId, purchaseId, paymentId);
  const receipts = (await receiptsOfPayments(tx, organizationId, [payment.id])).get(payment.id) ?? [];
  const current = toSupplierPaymentView(payment, receipts);

  const paymentDate =
    changes.paymentDate === undefined || changes.paymentDate === current.paymentDate
      ? current.paymentDate
      : paymentDay(changes.paymentDate, now);

  const currentCents = toCents(payment.amount);
  const cents = changes.amount === undefined ? currentCents : amountInCents(changes.amount);
  if (cents !== currentCents) {
    const payable = payableCents(
      { status: purchase.status, total: purchase.total, paymentsTracked: purchase.payments_tracked },
      purchase.settledCents - currentCents,
    );
    if (payable === null) {
      throw new RuleError('CONFLICT', purchase.status === 'CANCELLED' ? CANCELLED_MESSAGE : NO_PAYMENT_DATA_MESSAGE);
    }
    if (cents > payable) {
      throw new RuleError('INVALID', purchase.status === 'PENDING' ? overAdvanceMessage(payable) : overBalanceMessage(payable));
    }
  }

  const paymentMethodId = changes.paymentMethodId ?? payment.paymentMethodId;
  if (paymentMethodId !== payment.paymentMethodId) await assertPayableMethod(tx, organizationId, paymentMethodId);

  const notes = changes.notes === undefined ? current.notes : changes.notes?.trim() || null;
  const diff = auditChanges(
    { paymentDate: current.paymentDate, amount: currentCents / 100, paymentMethodId: payment.paymentMethodId, notes: current.notes },
    { paymentDate, amount: cents / 100, paymentMethodId, notes },
  );
  if (!diff) return current;

  const row = await tx.supplierPayment.update({
    where: { id: payment.id },
    data: { paymentDate: dateOf(paymentDate), amount: cents / 100, paymentMethodId, notes },
    select: supplierPaymentSelect,
  });
  await audit(tx, actor, 'supplier_payment.updated', { targetType: 'supplier_payment', targetId: payment.id, ...diff });
  return toSupplierPaymentView(row, receipts);
}

export async function deletePurchasePayment(
  tx: Prisma.TransactionClient,
  actor: Actor,
  purchaseId: string,
  paymentId: string,
): Promise<void> {
  assertOwner(actor);
  const { purchase, payment } = await lockPayment(tx, actor.organizationId, purchaseId, paymentId);
  await tx.supplierPayment.update({ where: { id: payment.id }, data: { isDeleted: true, deletedAt: new Date() } });
  await audit(tx, actor, 'supplier_payment.deleted', {
    targetType: 'supplier_payment',
    targetId: payment.id,
    oldValues: {
      purchaseId: purchase.id,
      purchaseNumber: purchase.purchase_number,
      supplierId: purchase.supplier_id,
      paymentDate: dayOf(payment.paymentDate),
      amount: payment.amount.toNumber(),
      paymentMethodId: payment.paymentMethodId,
      notes: payment.notes,
      ...(payment.allocationId ? { allocationId: payment.allocationId } : {}),
    },
  });
}
