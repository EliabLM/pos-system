import type { Prisma } from '../../generated/prisma/client.js';
import type { PurchaseKind, PurchaseStatus } from '../../generated/prisma/enums.js';
import type { Actor } from '../../domain/actor.js';
import { businessDayKey, businessDayStart, isBusinessDay } from '../../domain/business-day.js';
import { RuleError } from '../../domain/errors.js';
import { amountInCents } from '../../domain/money-amount.js';
import { assertOwner } from '../../domain/owner-only.js';
import { discountedCentsOf, paidCentsOf, planRuleOf, toCents } from '../../domain/purchase-payable.js';
import type { PaymentPlanFrequency } from '../../domain/payment-plan.js';
import { audit, auditChanges } from './audit.js';
import { setPurchasePaymentPlan, type NewPaymentPlan } from './payment-plans.js';
import { nextPurchaseNumber, SUPPLIER_MISSING_MESSAGE } from './purchases.js';

export const OPENING_BALANCE_NOT_FOUND_MESSAGE = 'Saldo inicial no encontrado';
export const FUTURE_BALANCE_DATE_MESSAGE = 'La fecha del saldo inicial no puede ser futura';
export const INVALID_BALANCE_DATE_MESSAGE = 'La fecha del saldo inicial no es válida';
export const HAS_PAYMENTS_DELETE_MESSAGE = 'El saldo inicial tiene pagos registrados. Para borrarlo, primero borra sus pagos';
export const HAS_DISCOUNTS_DELETE_MESSAGE =
  'El saldo inicial tiene rebajas registradas. Para borrarlo, primero borra sus rebajas';
export const NO_CHANGES_MESSAGE = 'Envía lo que quieres cambiar';
export const ALREADY_TRACKED_MESSAGE = 'Esta compra ya lleva sus pagos en POS';
export const NOT_RECEIVED_OWED_MESSAGE = 'Solo una compra recibida se puede marcar con Todavía la debo';
export const NOT_MARKED_MESSAGE = 'Esta compra no está marcada con Todavía la debo';
export const HAS_PAYMENTS_UNDO_MESSAGE = 'La compra tiene pagos registrados. Para deshacer la marca, primero borra sus pagos';
export const HAS_DISCOUNTS_UNDO_MESSAGE =
  'La compra tiene rebajas registradas. Para deshacer la marca, primero borra sus rebajas';
const PURCHASE_NOT_FOUND_MESSAGE = 'Compra no encontrada';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const pesos = (cents: number) => `$ ${(cents / 100).toLocaleString('es-CO')}`;
const belowPaidMessage = (cents: number, discounted: boolean) =>
  `El saldo inicial no puede quedar por debajo de lo ya pagado${discounted ? ' y rebajado' : ''}: ${pesos(cents)}`;

export interface NewOpeningBalance {
  supplierId: string;
  amount: number;
  date: string;
  notes?: string | null | undefined;
  plan?: NewPaymentPlan | null | undefined;
}

export interface OpeningBalanceChanges {
  amount?: number | undefined;
  date?: string | undefined;
  notes?: string | null | undefined;
}

function balanceDay(value: string, now: Date): string {
  if (!isBusinessDay(value) || new Date(`${value}T00:00:00.000Z`).toISOString().slice(0, 10) !== value) {
    throw new RuleError('INVALID', INVALID_BALANCE_DATE_MESSAGE);
  }
  if (value > businessDayKey(now)) throw new RuleError('INVALID', FUTURE_BALANCE_DATE_MESSAGE);
  return value;
}

interface LockedRow {
  id: string;
  supplier_id: string;
  purchase_number: string;
  kind: PurchaseKind;
  status: PurchaseStatus;
  total: { toString(): string };
  payments_tracked: boolean;
  owed_marked_at: Date | null;
  purchase_date: Date;
  notes: string | null;
  plan_frequency: PaymentPlanFrequency | null;
  plan_installment: { toString(): string } | null;
  plan_first_date: Date | null;
}

async function lockRow(tx: Prisma.TransactionClient, organizationId: string, id: string, message: string) {
  if (!UUID.test(id)) throw new RuleError('NOT_FOUND', message);
  const [row] = await tx.$queryRaw<LockedRow[]>`
    SELECT id::text AS id, supplier_id::text AS supplier_id, purchase_number, kind::text AS kind, status, total,
      payments_tracked, owed_marked_at, purchase_date, notes,
      plan_frequency::text AS plan_frequency, plan_installment, plan_first_date
    FROM purchases
    WHERE id = ${id}::uuid AND organization_id = ${organizationId}::uuid AND is_deleted = false
    FOR UPDATE`;
  if (!row) throw new RuleError('NOT_FOUND', message);
  const payments = await tx.supplierPayment.findMany({
    where: { purchaseId: row.id, isDeleted: false },
    select: { amount: true },
  });
  const discounts = await tx.supplierDiscount.findMany({
    where: { purchaseId: row.id, isDeleted: false },
    select: { amount: true },
  });
  return { ...row, paidCents: paidCentsOf({ payments }), discountedCents: discountedCentsOf({ discounts }) };
}

async function lockOpeningBalance(tx: Prisma.TransactionClient, organizationId: string, id: string) {
  const row = await lockRow(tx, organizationId, id, OPENING_BALANCE_NOT_FOUND_MESSAGE);
  if (row.kind !== 'OPENING_BALANCE') throw new RuleError('NOT_FOUND', OPENING_BALANCE_NOT_FOUND_MESSAGE);
  return row;
}

const planValues = (row: LockedRow) => {
  const rule = planRuleOf({
    planFrequency: row.plan_frequency,
    planInstallment: row.plan_installment,
    planFirstDate: row.plan_first_date,
  });
  return rule ? { ...rule } : null;
};

export async function createOpeningBalance(
  tx: Prisma.TransactionClient,
  actor: Actor,
  input: NewOpeningBalance,
  now: Date = new Date(),
): Promise<string> {
  assertOwner(actor);
  const { organizationId } = actor;
  const cents = amountInCents(input.amount);
  const date = balanceDay(input.date, now);
  const supplier = await tx.supplier.findFirst({
    where: { id: input.supplierId, organizationId, isDeleted: false },
    select: { id: true },
  });
  if (!supplier) throw new RuleError('INVALID', SUPPLIER_MISSING_MESSAGE);

  const notes = input.notes?.trim() || null;
  const { purchaseNumber, createdAt } = await nextPurchaseNumber(tx, organizationId, 'SALDO');
  const day = businessDayStart(date);
  const row = await tx.purchase.create({
    data: {
      organizationId,
      supplierId: supplier.id,
      purchaseNumber,
      createdAt,
      kind: 'OPENING_BALANCE',
      status: 'RECEIVED',
      total: cents / 100,
      purchaseDate: day,
      receivedDate: day,
      notes,
    },
    select: { id: true },
  });
  await audit(tx, actor, 'opening_balance.created', {
    targetType: 'purchase',
    targetId: row.id,
    newValues: { purchaseNumber, supplierId: supplier.id, amount: cents / 100, date, notes },
  });
  if (input.plan) await setPurchasePaymentPlan(tx, actor, row.id, input.plan);
  return row.id;
}

export async function updateOpeningBalance(
  tx: Prisma.TransactionClient,
  actor: Actor,
  id: string,
  changes: OpeningBalanceChanges,
  now: Date = new Date(),
): Promise<void> {
  assertOwner(actor);
  if (Object.values(changes).every((value) => value === undefined)) throw new RuleError('INVALID', NO_CHANGES_MESSAGE);
  const row = await lockOpeningBalance(tx, actor.organizationId, id);
  const currentDate = businessDayKey(row.purchase_date);
  const currentCents = toCents(row.total);

  const cents = changes.amount === undefined ? currentCents : amountInCents(changes.amount);
  const settledCents = row.paidCents + row.discountedCents;
  if (cents !== currentCents && cents < settledCents) {
    throw new RuleError('INVALID', belowPaidMessage(settledCents, row.discountedCents > 0));
  }
  const date = changes.date === undefined || changes.date === currentDate ? currentDate : balanceDay(changes.date, now);
  const notes = changes.notes === undefined ? row.notes : changes.notes?.trim() || null;

  const diff = auditChanges(
    { amount: currentCents / 100, date: currentDate, notes: row.notes },
    { amount: cents / 100, date, notes },
  );
  if (!diff) return;
  const day = businessDayStart(date);
  await tx.purchase.update({
    where: { id: row.id },
    data: { total: cents / 100, purchaseDate: day, receivedDate: day, notes },
  });
  await audit(tx, actor, 'opening_balance.updated', {
    targetType: 'purchase',
    targetId: row.id,
    oldValues: { ...diff.oldValues, purchaseNumber: row.purchase_number },
    newValues: diff.newValues,
  });
}

export async function deleteOpeningBalance(tx: Prisma.TransactionClient, actor: Actor, id: string): Promise<void> {
  assertOwner(actor);
  const row = await lockOpeningBalance(tx, actor.organizationId, id);
  if (row.paidCents > 0) throw new RuleError('CONFLICT', HAS_PAYMENTS_DELETE_MESSAGE);
  if (row.discountedCents > 0) throw new RuleError('CONFLICT', HAS_DISCOUNTS_DELETE_MESSAGE);
  await tx.purchase.update({ where: { id: row.id }, data: { isDeleted: true, deletedAt: new Date() } });
  await audit(tx, actor, 'opening_balance.deleted', {
    targetType: 'purchase',
    targetId: row.id,
    oldValues: {
      purchaseNumber: row.purchase_number,
      supplierId: row.supplier_id,
      amount: toCents(row.total) / 100,
      date: businessDayKey(row.purchase_date),
      notes: row.notes,
      plan: planValues(row),
    },
  });
}

export async function markPurchaseStillOwed(tx: Prisma.TransactionClient, actor: Actor, id: string): Promise<void> {
  assertOwner(actor);
  const row = await lockRow(tx, actor.organizationId, id, PURCHASE_NOT_FOUND_MESSAGE);
  if (row.status !== 'RECEIVED') throw new RuleError('CONFLICT', NOT_RECEIVED_OWED_MESSAGE);
  if (row.payments_tracked) throw new RuleError('CONFLICT', ALREADY_TRACKED_MESSAGE);
  await tx.purchase.update({ where: { id: row.id }, data: { paymentsTracked: true, owedMarkedAt: new Date() } });
  await audit(tx, actor, 'purchase.still_owed', {
    targetType: 'purchase',
    targetId: row.id,
    oldValues: { paymentsTracked: false },
    newValues: { paymentsTracked: true, purchaseNumber: row.purchase_number, total: toCents(row.total) / 100 },
  });
}

export async function undoPurchaseStillOwed(tx: Prisma.TransactionClient, actor: Actor, id: string): Promise<void> {
  assertOwner(actor);
  const row = await lockRow(tx, actor.organizationId, id, PURCHASE_NOT_FOUND_MESSAGE);
  if (row.kind !== 'PURCHASE' || row.owed_marked_at === null) throw new RuleError('CONFLICT', NOT_MARKED_MESSAGE);
  if (row.paidCents > 0) throw new RuleError('CONFLICT', HAS_PAYMENTS_UNDO_MESSAGE);
  if (row.discountedCents > 0) throw new RuleError('CONFLICT', HAS_DISCOUNTS_UNDO_MESSAGE);
  await tx.purchase.update({
    where: { id: row.id },
    data: { paymentsTracked: false, owedMarkedAt: null, planFrequency: null, planInstallment: null, planFirstDate: null },
  });
  await audit(tx, actor, 'purchase.still_owed_undone', {
    targetType: 'purchase',
    targetId: row.id,
    oldValues: { paymentsTracked: true, purchaseNumber: row.purchase_number, plan: planValues(row) },
    newValues: { paymentsTracked: false },
  });
}
