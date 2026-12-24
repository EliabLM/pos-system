import type { PaymentType, PurchaseStatus } from '../../generated/prisma/enums.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { businessDayKey, isBusinessDay } from '../../domain/business-day.js';
import { RuleError } from '../../domain/errors.js';
import { assertOwner } from '../../domain/owner-only.js';
import { paidCentsOf, payableCents } from '../../domain/purchase-payable.js';
import { audit } from './audit.js';

const PURCHASE_NOT_FOUND_MESSAGE = 'Compra no encontrada';
export const FUTURE_DATE_MESSAGE = 'La fecha del pago no puede ser futura';
export const INVALID_DATE_MESSAGE = 'La fecha del pago no es válida';
export const AMOUNT_MESSAGE = 'El monto debe ser mayor a 0';
export const AMOUNT_TOO_LARGE_MESSAGE = 'El monto no puede pasar de 9.999.999.999,99';
export const AMOUNT_DECIMALS_MESSAGE = 'El monto admite como mucho dos decimales';
export const CREDIT_MESSAGE = 'Un pago a proveedor no se hace a crédito';
export const PAYMENT_METHOD_MESSAGE = 'El medio de pago no existe o está inactivo';
export const CANCELLED_MESSAGE = 'No se puede pagar una compra cancelada';
export const NO_PAYMENT_DATA_MESSAGE =
  'Esta compra se recibió antes de registrar pagos en POS y no tiene datos de pago: no admite pagos';
export const HAS_PAYMENTS_CANCEL_MESSAGE = 'La compra tiene pagos registrados. Para cancelarla, primero borra sus pagos';
const MAX_CENTS = 999_999_999_999;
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

export const toSupplierPaymentView = (row: SupplierPaymentRow): SupplierPaymentView => ({
  id: row.id,
  paymentDate: dayOf(row.paymentDate),
  amount: row.amount.toNumber(),
  paymentMethod: row.paymentMethod,
  notes: row.notes,
  createdBy: row.createdBy,
  createdAt: row.createdAt,
});

function paymentDay(value: string | undefined, now: Date): string {
  const today = businessDayKey(now);
  if (value === undefined) return today;
  if (!isBusinessDay(value) || dayOf(dateOf(value)) !== value) throw new RuleError('INVALID', INVALID_DATE_MESSAGE);
  if (value > today) throw new RuleError('INVALID', FUTURE_DATE_MESSAGE);
  return value;
}

function amountInCents(amount: number): number {
  if (!Number.isFinite(amount) || amount <= 0) throw new RuleError('INVALID', AMOUNT_MESSAGE);
  const cents = Math.round(amount * 100);
  if (Math.abs(cents - amount * 100) > 1e-6) throw new RuleError('INVALID', AMOUNT_DECIMALS_MESSAGE);
  if (cents > MAX_CENTS) throw new RuleError('INVALID', AMOUNT_TOO_LARGE_MESSAGE);
  return cents;
}

async function lockPayablePurchase(tx: Prisma.TransactionClient, organizationId: string, id: string) {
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
  return { ...row, paidCents: paidCentsOf({ payments }) };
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

  const method = await tx.paymentMethod.findFirst({
    where: { id: input.paymentMethodId, organizationId, isDeleted: false, isActive: true },
    select: { type: true },
  });
  if (!method) throw new RuleError('INVALID', PAYMENT_METHOD_MESSAGE);
  if (method.type === 'CREDIT') throw new RuleError('INVALID', CREDIT_MESSAGE);

  const purchase = await lockPayablePurchase(tx, organizationId, purchaseId);
  if (purchase.status === 'CANCELLED') throw new RuleError('CONFLICT', CANCELLED_MESSAGE);
  const payable = payableCents(
    { status: purchase.status, total: purchase.total, paymentsTracked: purchase.payments_tracked },
    purchase.paidCents,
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
