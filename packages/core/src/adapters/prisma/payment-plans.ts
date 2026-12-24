import type { Prisma } from '../../generated/prisma/client.js';
import type { PurchaseStatus } from '../../generated/prisma/enums.js';
import type { Actor } from '../../domain/actor.js';
import { isBusinessDay } from '../../domain/business-day.js';
import { RuleError } from '../../domain/errors.js';
import { assertOwner } from '../../domain/owner-only.js';
import { installmentCount, MAX_INSTALLMENTS, type PaymentPlanFrequency, type PaymentPlanRule } from '../../domain/payment-plan.js';
import { discountedCentsOf, paidCentsOf, payableCents, planRuleOf } from '../../domain/purchase-payable.js';
import { audit } from './audit.js';

const PURCHASE_NOT_FOUND_MESSAGE = 'Compra no encontrada';
export const INSTALLMENT_REQUIRED_MESSAGE = 'Escribe el valor de la cuota';
export const INSTALLMENT_AMOUNT_MESSAGE = 'El valor de la cuota debe ser mayor a 0';
export const INSTALLMENT_DECIMALS_MESSAGE = 'El valor de la cuota admite como mucho dos decimales';
export const FIRST_DATE_MESSAGE = 'La primera fecha no es válida';
export const TOO_MANY_INSTALLMENTS_MESSAGE = `El plan no puede tener más de ${MAX_INSTALLMENTS} cuotas: sube el valor de la cuota`;
export const PENDING_PLAN_MESSAGE = 'Una compra pendiente todavía no se debe: define el plan al recibirla';
export const CANCELLED_PLAN_MESSAGE = 'Una compra cancelada no tiene plan de pagos';
export const PAID_PLAN_MESSAGE = 'La compra ya está pagada: no tiene saldo para un plan';
export const NO_PAYMENT_DATA_PLAN_MESSAGE = 'Esta compra no tiene datos de pago: no admite un plan';
const MAX_CENTS = 999_999_999_999;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface NewPaymentPlan {
  frequency: PaymentPlanFrequency;
  installmentAmount?: number | null | undefined;
  firstDate: string;
}

const dateOf = (day: string) => new Date(`${day}T00:00:00.000Z`);

function firstDayOf(value: string): string {
  if (!isBusinessDay(value) || Number.isNaN(dateOf(value).getTime()) || dateOf(value).toISOString().slice(0, 10) !== value) {
    throw new RuleError('INVALID', FIRST_DATE_MESSAGE);
  }
  return value;
}

function installmentOf(input: NewPaymentPlan): number | null {
  if (input.frequency === 'ONCE') return null;
  const amount = input.installmentAmount;
  if (amount === null || amount === undefined) throw new RuleError('INVALID', INSTALLMENT_REQUIRED_MESSAGE);
  if (!Number.isFinite(amount) || amount <= 0) throw new RuleError('INVALID', INSTALLMENT_AMOUNT_MESSAGE);
  if (amount > MAX_CENTS / 100) throw new RuleError('INVALID', INSTALLMENT_AMOUNT_MESSAGE);
  const fixed = amount.toFixed(2);
  if (Number(fixed) !== amount) throw new RuleError('INVALID', INSTALLMENT_DECIMALS_MESSAGE);
  return amount;
}

interface LockedPurchase {
  id: string;
  purchase_number: string;
  status: PurchaseStatus;
  total: { toString(): string };
  payments_tracked: boolean;
  plan_frequency: PaymentPlanFrequency | null;
  plan_installment: { toString(): string } | null;
  plan_first_date: Date | null;
}

async function lockPurchase(tx: Prisma.TransactionClient, organizationId: string, id: string): Promise<LockedPurchase> {
  if (!UUID.test(id)) throw new RuleError('NOT_FOUND', PURCHASE_NOT_FOUND_MESSAGE);
  const [row] = await tx.$queryRaw<LockedPurchase[]>`
    SELECT id::text AS id, purchase_number, status, total, payments_tracked,
      plan_frequency::text AS plan_frequency, plan_installment, plan_first_date
    FROM purchases
    WHERE id = ${id}::uuid AND organization_id = ${organizationId}::uuid AND is_deleted = false
    FOR UPDATE`;
  if (!row) throw new RuleError('NOT_FOUND', PURCHASE_NOT_FOUND_MESSAGE);
  return row;
}

const currentRule = (purchase: LockedPurchase): PaymentPlanRule | null =>
  planRuleOf({
    planFrequency: purchase.plan_frequency,
    planInstallment: purchase.plan_installment,
    planFirstDate: purchase.plan_first_date,
  });

const sameRule = (a: PaymentPlanRule, b: PaymentPlanRule): boolean =>
  a.frequency === b.frequency && a.installmentAmount === b.installmentAmount && a.firstDate === b.firstDate;

const ruleValues = (purchase: LockedPurchase, rule: PaymentPlanRule): Prisma.InputJsonObject => ({
  purchaseNumber: purchase.purchase_number,
  frequency: rule.frequency,
  installmentAmount: rule.installmentAmount,
  firstDate: rule.firstDate,
});

export async function setPurchasePaymentPlan(
  tx: Prisma.TransactionClient,
  actor: Actor,
  purchaseId: string,
  input: NewPaymentPlan,
): Promise<void> {
  assertOwner(actor);
  const rule: PaymentPlanRule = {
    frequency: input.frequency,
    installmentAmount: installmentOf(input),
    firstDate: firstDayOf(input.firstDate),
  };

  const purchase = await lockPurchase(tx, actor.organizationId, purchaseId);
  const previous = currentRule(purchase);
  if (previous && sameRule(previous, rule)) return;
  if (purchase.status === 'PENDING') throw new RuleError('CONFLICT', PENDING_PLAN_MESSAGE);
  if (purchase.status === 'CANCELLED') throw new RuleError('CONFLICT', CANCELLED_PLAN_MESSAGE);
  if (!purchase.payments_tracked) throw new RuleError('CONFLICT', NO_PAYMENT_DATA_PLAN_MESSAGE);
  const payments = await tx.supplierPayment.findMany({
    where: { purchaseId: purchase.id, isDeleted: false },
    select: { amount: true },
  });
  const discounts = await tx.supplierDiscount.findMany({
    where: { purchaseId: purchase.id, isDeleted: false },
    select: { amount: true },
  });
  const balanceCents =
    payableCents(
      { status: purchase.status, total: purchase.total, paymentsTracked: true },
      paidCentsOf({ payments }) + discountedCentsOf({ discounts }),
    ) ?? 0;
  if (balanceCents === 0) throw new RuleError('CONFLICT', PAID_PLAN_MESSAGE);
  if (installmentCount(rule, balanceCents / 100) > MAX_INSTALLMENTS) {
    throw new RuleError('INVALID', TOO_MANY_INSTALLMENTS_MESSAGE);
  }

  await tx.purchase.update({
    where: { id: purchase.id },
    data: {
      planFrequency: rule.frequency,
      planInstallment: rule.installmentAmount,
      planFirstDate: dateOf(rule.firstDate),
    },
  });
  await audit(tx, actor, previous ? 'payment_plan.updated' : 'payment_plan.created', {
    targetType: 'purchase',
    targetId: purchase.id,
    ...(previous ? { oldValues: ruleValues(purchase, previous) } : {}),
    newValues: ruleValues(purchase, rule),
  });
}

export async function removePurchasePaymentPlan(
  tx: Prisma.TransactionClient,
  actor: Actor,
  purchaseId: string,
): Promise<void> {
  assertOwner(actor);
  const purchase = await lockPurchase(tx, actor.organizationId, purchaseId);
  const previous = currentRule(purchase);
  if (!previous) return;
  await tx.purchase.update({
    where: { id: purchase.id },
    data: { planFrequency: null, planInstallment: null, planFirstDate: null },
  });
  await audit(tx, actor, 'payment_plan.removed', {
    targetType: 'purchase',
    targetId: purchase.id,
    oldValues: ruleValues(purchase, previous),
  });
}
