import type { Prisma } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { businessDayKey } from '../../domain/business-day.js';
import { RuleError } from '../../domain/errors.js';
import { assertOwner } from '../../domain/owner-only.js';
import { payableCents, toCents } from '../../domain/purchase-payable.js';
import { AMOUNT_DECIMALS_MESSAGE, AMOUNT_MESSAGE, AMOUNT_TOO_LARGE_MESSAGE, amountInCents } from '../../domain/money-amount.js';
import { audit, auditChanges } from './audit.js';
import { lockPayablePurchase, NO_CHANGES_MESSAGE } from './supplier-payments.js';

export const DISCOUNT_NOT_FOUND_MESSAGE = 'La rebaja no existe';
export const REASON_MESSAGE = 'Escribe el motivo de la rebaja';
export const PENDING_DISCOUNT_MESSAGE = 'Una compra pendiente no admite rebajas: recíbela primero';
export const CANCELLED_DISCOUNT_MESSAGE = 'No se puede rebajar una compra cancelada';
export const NO_PAYMENT_DATA_DISCOUNT_MESSAGE =
  'Esta compra se recibió antes de registrar pagos en POS y no tiene datos de pago: no admite rebajas';
export { AMOUNT_DECIMALS_MESSAGE, AMOUNT_MESSAGE, AMOUNT_TOO_LARGE_MESSAGE };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_REASON = 500;

const pesos = (cents: number) => `$ ${(cents / 100).toLocaleString('es-CO')}`;
const overBalanceMessage = (cents: number) => `La rebaja supera el saldo por pagar de la compra: ${pesos(cents)}`;

export interface NewSupplierDiscount {
  amount: number;
  reason: string;
}

export interface SupplierDiscountChanges {
  amount?: number | undefined;
  reason?: string | undefined;
}

export interface SupplierDiscountView {
  id: string;
  discountDate: string;
  amount: number;
  reason: string;
  createdBy: { id: string; name: string };
  createdAt: Date;
}

export const supplierDiscountSelect = {
  id: true,
  discountDate: true,
  amount: true,
  reason: true,
  createdAt: true,
  createdBy: { select: { id: true, name: true } },
} satisfies Prisma.SupplierDiscountSelect;

export const liveDiscounts = {
  where: { isDeleted: false },
  select: supplierDiscountSelect,
  orderBy: [{ discountDate: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
} satisfies Prisma.Purchase$discountsArgs;

type SupplierDiscountRow = Prisma.SupplierDiscountGetPayload<{ select: typeof supplierDiscountSelect }>;

const dayOf = (date: Date) => date.toISOString().slice(0, 10);
const dateOf = (day: string) => new Date(`${day}T00:00:00.000Z`);

export const toSupplierDiscountView = (row: SupplierDiscountRow): SupplierDiscountView => ({
  id: row.id,
  discountDate: dayOf(row.discountDate),
  amount: row.amount.toNumber(),
  reason: row.reason,
  createdBy: row.createdBy,
  createdAt: row.createdAt,
});

function reasonOf(value: string): string {
  const reason = value.trim();
  if (!reason) throw new RuleError('INVALID', REASON_MESSAGE);
  if (reason.length > MAX_REASON) throw new RuleError('INVALID', `El motivo no puede superar ${MAX_REASON} caracteres`);
  return reason;
}

type LockedPurchase = Awaited<ReturnType<typeof lockPayablePurchase>>;

function assertDiscountable(purchase: LockedPurchase): void {
  if (purchase.status === 'PENDING') throw new RuleError('CONFLICT', PENDING_DISCOUNT_MESSAGE);
  if (purchase.status === 'CANCELLED') throw new RuleError('CONFLICT', CANCELLED_DISCOUNT_MESSAGE);
  if (!purchase.payments_tracked) throw new RuleError('CONFLICT', NO_PAYMENT_DATA_DISCOUNT_MESSAGE);
}

const payableOf = (purchase: LockedPurchase, settledCents: number): number =>
  payableCents({ status: purchase.status, total: purchase.total, paymentsTracked: purchase.payments_tracked }, settledCents) ?? 0;

export async function recordPurchaseDiscount(
  tx: Prisma.TransactionClient,
  actor: Actor,
  purchaseId: string,
  input: NewSupplierDiscount,
  now: Date = new Date(),
): Promise<SupplierDiscountView> {
  assertOwner(actor);
  const { organizationId } = actor;
  const cents = amountInCents(input.amount);
  const reason = reasonOf(input.reason);

  const purchase = await lockPayablePurchase(tx, organizationId, purchaseId);
  assertDiscountable(purchase);
  const payable = payableOf(purchase, purchase.settledCents);
  if (cents > payable) throw new RuleError('INVALID', overBalanceMessage(payable));

  const discountDate = businessDayKey(now);
  const row = await tx.supplierDiscount.create({
    data: {
      organizationId,
      supplierId: purchase.supplier_id,
      purchaseId: purchase.id,
      discountDate: dateOf(discountDate),
      amount: cents / 100,
      reason,
      createdById: actor.userId,
    },
    select: supplierDiscountSelect,
  });
  await audit(tx, actor, 'supplier_discount.created', {
    targetType: 'supplier_discount',
    targetId: row.id,
    newValues: {
      purchaseId: purchase.id,
      purchaseNumber: purchase.purchase_number,
      supplierId: purchase.supplier_id,
      discountDate,
      amount: cents / 100,
      reason,
    },
  });
  return toSupplierDiscountView(row);
}

async function lockDiscount(tx: Prisma.TransactionClient, organizationId: string, purchaseId: string, discountId: string) {
  const purchase = await lockPayablePurchase(tx, organizationId, purchaseId);
  if (!UUID.test(discountId)) throw new RuleError('NOT_FOUND', DISCOUNT_NOT_FOUND_MESSAGE);
  const discount = await tx.supplierDiscount.findFirst({
    where: { id: discountId, purchaseId: purchase.id, organizationId, isDeleted: false },
    select: supplierDiscountSelect,
  });
  if (!discount) throw new RuleError('NOT_FOUND', DISCOUNT_NOT_FOUND_MESSAGE);
  return { purchase, discount };
}

export async function updatePurchaseDiscount(
  tx: Prisma.TransactionClient,
  actor: Actor,
  purchaseId: string,
  discountId: string,
  changes: SupplierDiscountChanges,
): Promise<SupplierDiscountView> {
  assertOwner(actor);
  if (Object.values(changes).every((value) => value === undefined)) throw new RuleError('INVALID', NO_CHANGES_MESSAGE);
  const { purchase, discount } = await lockDiscount(tx, actor.organizationId, purchaseId, discountId);
  const current = toSupplierDiscountView(discount);

  const currentCents = toCents(discount.amount);
  const cents = changes.amount === undefined ? currentCents : amountInCents(changes.amount);
  if (cents !== currentCents) {
    assertDiscountable(purchase);
    const payable = payableOf(purchase, purchase.settledCents - currentCents);
    if (cents > payable) throw new RuleError('INVALID', overBalanceMessage(payable));
  }
  const reason = changes.reason === undefined ? current.reason : reasonOf(changes.reason);

  const diff = auditChanges({ amount: currentCents / 100, reason: current.reason }, { amount: cents / 100, reason });
  if (!diff) return current;

  const row = await tx.supplierDiscount.update({
    where: { id: discount.id },
    data: { amount: cents / 100, reason },
    select: supplierDiscountSelect,
  });
  await audit(tx, actor, 'supplier_discount.updated', {
    targetType: 'supplier_discount',
    targetId: discount.id,
    ...diff,
  });
  return toSupplierDiscountView(row);
}

export async function deletePurchaseDiscount(
  tx: Prisma.TransactionClient,
  actor: Actor,
  purchaseId: string,
  discountId: string,
): Promise<void> {
  assertOwner(actor);
  const { purchase, discount } = await lockDiscount(tx, actor.organizationId, purchaseId, discountId);
  await tx.supplierDiscount.update({ where: { id: discount.id }, data: { isDeleted: true, deletedAt: new Date() } });
  await audit(tx, actor, 'supplier_discount.deleted', {
    targetType: 'supplier_discount',
    targetId: discount.id,
    oldValues: {
      purchaseId: purchase.id,
      purchaseNumber: purchase.purchase_number,
      supplierId: purchase.supplier_id,
      discountDate: dayOf(discount.discountDate),
      amount: discount.amount.toNumber(),
      reason: discount.reason,
    },
  });
}
