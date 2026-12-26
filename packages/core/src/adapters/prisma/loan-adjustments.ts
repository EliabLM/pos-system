import { Prisma } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { RuleError } from '../../domain/errors.js';
import { LOAN_PLAN_FREQUENCIES, LOAN_PLAN_KINDS, type LoanPlan } from '../../domain/loan-plan.js';
import { amountInCents } from '../../domain/money-amount.js';
import { assertOwner } from '../../domain/owner-only.js';
import { audit } from './audit.js';
import {
  checkedPlan,
  loanDiscountSelect,
  loanSelect,
  lockLoan,
  pastDay,
  planAuditValues,
  planCapitalCents,
  planData,
  planOfRow,
  restoresPlan,
  toLoanDiscountView,
  toLoanView,
  type LoanDiscountView,
  type LoanPlanInput,
  type LoanRow,
  type LoanView,
} from './loans.js';

export const PLAN_AFTER_PREPAYMENT_MESSAGE = 'Escribe el plan que te queda después del abono';
export const PLAN_AFTER_DISCOUNT_MESSAGE = 'Escribe el plan que te queda después de la rebaja';
export const PREPAYMENT_WITHOUT_PLAN_MESSAGE = 'El capital queda en cero: el abono no lleva plan';
export const DISCOUNT_WITHOUT_PLAN_MESSAGE = 'El capital queda en cero: la rebaja no lleva plan';
export const PLAN_HAS_PAYMENTS_MESSAGE = 'El plan nuevo ya tiene pagos: escribe el plan que queda';
export const FUTURE_DISCOUNT_MESSAGE = 'La fecha de la rebaja no puede ser futura';
export const INVALID_DISCOUNT_DATE_MESSAGE = 'La fecha de la rebaja no es válida';
export const REASON_MESSAGE = 'Escribe el motivo de la rebaja';
export const DISCOUNT_NOT_FOUND_MESSAGE = 'La rebaja no existe';
export const MAX_REASON = 500;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const pesos = (cents: number) => `$ ${(cents / 100).toLocaleString('es-CO')}`;
const dateOf = (day: string) => new Date(`${day}T00:00:00.000Z`);
const dayOf = (date: Date) => date.toISOString().slice(0, 10);
const centsOf = (value: { toString(): string }) => Math.round(Number(value.toString()) * 100);

export interface NewLoanDiscount {
  amount: number;
  discountDate?: string | undefined;
  reason: string;
  plan?: LoanPlanInput | null | undefined;
}

export interface LoanDiscountResult {
  discount: LoanDiscountView;
  loan: LoanView;
}

export interface PlanAfterUndo {
  plan?: LoanPlanInput | null | undefined;
}

export interface Wording {
  required: string;
  withoutPlan: string;
}

export const PREPAYMENT_WORDING: Wording = { required: PLAN_AFTER_PREPAYMENT_MESSAGE, withoutPlan: PREPAYMENT_WITHOUT_PLAN_MESSAGE };
const DISCOUNT_WORDING: Wording = { required: PLAN_AFTER_DISCOUNT_MESSAGE, withoutPlan: DISCOUNT_WITHOUT_PLAN_MESSAGE };

export const snapshotOf = (plan: LoanPlan | null): Prisma.InputJsonValue | typeof Prisma.DbNull =>
  plan
    ? {
        kind: plan.kind ?? 'EQUAL',
        frequency: plan.frequency,
        installments: plan.installments,
        installmentAmount: plan.installmentAmount,
        total: plan.total,
        firstDate: plan.firstDate,
        finalDate: plan.finalDate ?? null,
        monthlyRate: plan.monthlyRate,
      }
    : Prisma.DbNull;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function planOfSnapshot(value: unknown): LoanPlan | null {
  if (!isRecord(value)) return null;
  const { kind, frequency, installments, installmentAmount, total, firstDate, finalDate, monthlyRate } = value;
  const knownKind = LOAN_PLAN_KINDS.find((item) => item === kind);
  const knownFrequency = LOAN_PLAN_FREQUENCIES.find((item) => item === frequency);
  if (!knownKind || !knownFrequency) return null;
  if (typeof installments !== 'number' || typeof installmentAmount !== 'number' || typeof total !== 'number') return null;
  if (typeof firstDate !== 'string') return null;
  return {
    kind: knownKind,
    frequency: knownFrequency,
    installments,
    installmentAmount,
    total,
    firstDate,
    finalDate: typeof finalDate === 'string' ? finalDate : null,
    monthlyRate: typeof monthlyRate === 'number' ? monthlyRate : null,
  };
}

const loanDayOf = (loan: LoanRow) => dayOf(loan.loanDate);

export function planAfter(loan: LoanRow, leftCents: number, input: LoanPlanInput | null | undefined, wording: Wording): LoanPlan | null {
  if (leftCents === 0) {
    if (input) throw new RuleError('INVALID', wording.withoutPlan);
    return null;
  }
  if (!input) {
    if (planOfRow(loan)) throw new RuleError('INVALID', wording.required);
    return null;
  }
  return checkedPlan(input, leftCents / 100, loanDayOf(loan));
}

export const outstandingCentsOf = (loan: LoanRow) => Math.round(toLoanView(loan).outstanding * 100);

export async function replacePlan(tx: Prisma.TransactionClient, actor: Actor, loan: LoanRow, plan: LoanPlan | null): Promise<void> {
  await tx.loan.update({ where: { id: loan.id }, data: { ...planData(plan), planVersion: loan.planVersion + 1 } });
  const previous = planOfRow(loan);
  if (!previous && !plan) return;
  await audit(tx, actor, previous ? 'loan_plan.replaced' : 'loan_plan.created', {
    targetType: 'loan',
    targetId: loan.id,
    ...(previous ? { oldValues: planAuditValues(loan.lender, previous) } : {}),
    newValues: plan ? planAuditValues(loan.lender, plan) : { lender: loan.lender },
  });
}

export async function reloadLoan(tx: Prisma.TransactionClient, actor: Actor, id: string, now: Date): Promise<LoanView> {
  const row = await tx.loan.findFirstOrThrow({ where: { id, organizationId: actor.organizationId }, select: loanSelect });
  return toLoanView(row, now);
}

function reasonOf(value: string): string {
  const reason = value.trim();
  if (!reason) throw new RuleError('INVALID', REASON_MESSAGE);
  if (reason.length > MAX_REASON) throw new RuleError('INVALID', `El motivo no puede superar ${MAX_REASON} caracteres`);
  return reason;
}

export async function recordLoanDiscount(
  tx: Prisma.TransactionClient,
  actor: Actor,
  loanId: string,
  input: NewLoanDiscount,
  now: Date = new Date(),
): Promise<LoanDiscountResult> {
  assertOwner(actor);
  const discountDate = pastDay(input.discountDate, now, INVALID_DISCOUNT_DATE_MESSAGE, FUTURE_DISCOUNT_MESSAGE);
  const amountCents = amountInCents(input.amount);
  const reason = reasonOf(input.reason);

  const loan = await lockLoan(tx, actor, loanId);
  const outstanding = outstandingCentsOf(loan);
  if (amountCents > outstanding) throw new RuleError('INVALID', `La rebaja supera el capital que debes: ${pesos(outstanding)}`);
  const plan = planAfter(loan, outstanding - amountCents, input.plan, DISCOUNT_WORDING);

  const values = { loanId: loan.id, lender: loan.lender, discountDate, amount: amountCents / 100, reason };
  const row = await tx.loanDiscount.create({
    data: {
      organizationId: actor.organizationId,
      loanId: loan.id,
      discountDate: dateOf(discountDate),
      amount: values.amount,
      reason,
      planVersion: loan.planVersion,
      replacedPlan: snapshotOf(planOfRow(loan)),
      createdById: actor.userId,
    },
    select: loanDiscountSelect,
  });
  await audit(tx, actor, 'loan_discount.created', { targetType: 'loan_discount', targetId: row.id, newValues: values });
  await replacePlan(tx, actor, loan, plan);
  return { discount: toLoanDiscountView(row), loan: await reloadLoan(tx, actor, loan.id, now) };
}

export interface UndoneEvent {
  planVersion: number;
  replacedPlan: unknown;
  capitalCents: number;
}

export async function undoPlanEvent(
  tx: Prisma.TransactionClient,
  actor: Actor,
  loan: LoanRow,
  event: UndoneEvent,
  input: PlanAfterUndo,
): Promise<void> {
  const current = planOfRow(loan);
  if (restoresPlan(loan, event)) {
    const previous = planOfSnapshot(event.replacedPlan);
    await tx.loan.update({ where: { id: loan.id }, data: { ...planData(previous), planVersion: event.planVersion } });
    if (!current && !previous) return;
    await audit(tx, actor, 'loan_plan.restored', {
      targetType: 'loan',
      targetId: loan.id,
      oldValues: current ? planAuditValues(loan.lender, current) : { lender: loan.lender },
      newValues: previous ? planAuditValues(loan.lender, previous) : { lender: loan.lender },
    });
    return;
  }
  if (!current) return;
  if (!input.plan) throw new RuleError('INVALID', PLAN_HAS_PAYMENTS_MESSAGE);
  const plan = checkedPlan(input.plan, (planCapitalCents(loan) + event.capitalCents) / 100, loanDayOf(loan));
  await tx.loan.update({ where: { id: loan.id }, data: planData(plan) });
  await audit(tx, actor, 'loan_plan.updated', {
    targetType: 'loan',
    targetId: loan.id,
    oldValues: planAuditValues(loan.lender, current),
    newValues: planAuditValues(loan.lender, plan),
  });
}

export async function deleteLoanDiscount(
  tx: Prisma.TransactionClient,
  actor: Actor,
  loanId: string,
  discountId: string,
  input: PlanAfterUndo = {},
  now: Date = new Date(),
): Promise<LoanView> {
  assertOwner(actor);
  const loan = await lockLoan(tx, actor, loanId);
  if (!UUID.test(discountId)) throw new RuleError('NOT_FOUND', DISCOUNT_NOT_FOUND_MESSAGE);
  const discount = await tx.loanDiscount.findFirst({
    where: { id: discountId, loanId: loan.id, organizationId: actor.organizationId, isDeleted: false },
    select: { ...loanDiscountSelect, replacedPlan: true },
  });
  if (!discount) throw new RuleError('NOT_FOUND', DISCOUNT_NOT_FOUND_MESSAGE);
  await undoPlanEvent(tx, actor, loan, { ...discount, capitalCents: centsOf(discount.amount) }, input);
  await tx.loanDiscount.update({ where: { id: discount.id }, data: { isDeleted: true, deletedAt: new Date() } });
  await audit(tx, actor, 'loan_discount.deleted', {
    targetType: 'loan_discount',
    targetId: discount.id,
    oldValues: {
      loanId: loan.id,
      lender: loan.lender,
      discountDate: dayOf(discount.discountDate),
      amount: discount.amount.toNumber(),
      reason: discount.reason,
    },
  });
  return reloadLoan(tx, actor, loan.id, now);
}
