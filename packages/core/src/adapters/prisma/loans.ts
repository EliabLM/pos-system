import type { PaymentType } from '../../generated/prisma/enums.js';
import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { businessDayKey, isBusinessDay } from '../../domain/business-day.js';
import { RuleError } from '../../domain/errors.js';
import { capitalCentsOf, committedCents, loanFigures, loansSummary, type LoanStatus, type LoansSummary } from '../../domain/loan-figures.js';
import { loansDue, nextDueOf, type DueLoan, type LoansDue, type NextDue } from '../../domain/loan-due.js';
import {
  BELOW_PRINCIPAL_MESSAGE,
  interestOnlyPlan,
  LOAN_PLAN_FREQUENCIES,
  LOAN_PLAN_KINDS,
  planTotal,
  FIRST_DATE_BEFORE_LOAN_MESSAGE,
  loanInstallments,
  loanPlanProblem,
  loanPlanStanding,
  planFigures,
  type LoanInstallment,
  type LoanPlan,
  type LoanPlanFigures,
  type LoanPlanFrequency,
  type LoanPlanKind,
  type LoanPlanStanding,
} from '../../domain/loan-plan.js';
import { amountInCents } from '../../domain/money-amount.js';
import { foldName } from '../../domain/name-match.js';
import { assertOwner } from '../../domain/owner-only.js';
import { audit } from './audit.js';
import { receiptsOfPayments, type PaymentReceiptRef } from './payment-receipts.js';

export const NOT_FOUND_MESSAGE = 'El préstamo no existe';
export const LENDER_MESSAGE = 'Escribe quién te prestó';
export const FUTURE_LOAN_DATE_MESSAGE = 'La fecha del préstamo no puede ser futura';
export const INVALID_LOAN_DATE_MESSAGE = 'La fecha del préstamo no es válida';
export const FUTURE_DISBURSEMENT_MESSAGE = 'La fecha de la entrada no puede ser futura';
export const INVALID_DISBURSEMENT_DATE_MESSAGE = 'La fecha de la entrada no es válida';
export const DISBURSEMENT_BEFORE_LOAN_MESSAGE = 'La plata no pudo entrar antes de la fecha del préstamo';
export const DISBURSED_OVER_PRINCIPAL_MESSAGE = 'La plata entregada no puede superar el capital';
export const PRINCIPAL_BELOW_COMMITTED_MESSAGE = 'El capital no puede quedar por debajo de lo ya pagado y rebajado';
export const CREDIT_MESSAGE = 'La entrada de un préstamo no puede ser a crédito';
export const PAYMENT_METHOD_MESSAGE = 'El medio de pago no existe o está inactivo';
export const NO_CHANGES_MESSAGE = 'Envía lo que quieres cambiar';
export const HAS_PAYMENTS_MESSAGE = 'El préstamo tiene pagos: no se puede borrar';
export const HAS_DISCOUNTS_MESSAGE = 'El préstamo tiene rebajas: no se puede borrar';
export const MAX_LENDER = 120;
export const MAX_LENDER_SUGGESTIONS = 10;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface DisbursementInput {
  date: string;
  paymentMethodId: string;
  amount?: number | undefined;
}

export interface LoanPlanInput {
  kind?: LoanPlanKind | undefined;
  frequency: LoanPlanFrequency;
  installments?: number | undefined;
  installmentAmount: number;
  firstDate: string;
  finalDate?: string | undefined;
  total?: number | undefined;
  monthlyRate?: number | null | undefined;
}

export interface NewLoan {
  lender: string;
  principal: number;
  loanDate?: string | undefined;
  notes?: string | null | undefined;
  disbursement?: DisbursementInput | null | undefined;
  plan?: LoanPlanInput | null | undefined;
}

export interface LoanPlanView extends Omit<LoanPlan, 'kind' | 'finalDate'>, LoanPlanFigures, LoanPlanStanding {
  nextDue: NextDue | null;
  kind: LoanPlanKind;
  finalDate: string | null;
  capital: number;
  paid: number;
  interestPaid: number;
}

export interface LoanChanges {
  lender?: string | undefined;
  principal?: number | undefined;
  loanDate?: string | undefined;
  notes?: string | null | undefined;
  disbursement?: DisbursementInput | null | undefined;
}

export interface LoanView {
  id: string;
  lender: string;
  principal: number;
  loanDate: string;
  notes: string | null;
  disbursement: {
    date: string;
    paymentMethod: { id: string; name: string; type: PaymentType };
    amount: number;
    deducted: number;
  } | null;
  capitalPaid: number;
  interestPaid: number;
  discounted: number;
  outstanding: number;
  planCapital: number;
  status: LoanStatus;
  canDelete: boolean;
  plan: LoanPlanView | null;
  createdBy: { id: string; name: string };
  createdAt: Date;
}

export type LoanPaymentKind = 'PAYMENT' | 'PREPAYMENT';

export interface LoanPaymentView {
  id: string;
  kind: LoanPaymentKind;
  deleteNeedsPlan: boolean;
  deleteRemovesPlan: boolean;
  paymentDate: string;
  amount: number;
  interest: number;
  capital: number;
  paymentMethod: { id: string; name: string; type: PaymentType };
  notes: string | null;
  receipts: PaymentReceiptRef[];
  createdBy: { id: string; name: string };
  createdAt: Date;
}

export interface LoanDiscountView {
  id: string;
  discountDate: string;
  amount: number;
  reason: string;
  deleteNeedsPlan: boolean;
  deleteRemovesPlan: boolean;
  createdBy: { id: string; name: string };
  createdAt: Date;
}

export interface LoanDetail extends LoanView {
  receipts: PaymentReceiptRef[];
  payments: LoanPaymentView[];
  discounts: LoanDiscountView[];
  installments: LoanInstallment[];
}

export type LoanListSummary = LoansSummary & LoansDue;

export interface LoanList {
  summary: LoanListSummary;
  data: LoanView[];
}

export interface LenderSuggestion {
  name: string;
  loans: number;
}

export const loanSelect = {
  id: true,
  lender: true,
  principal: true,
  loanDate: true,
  notes: true,
  disbursedOn: true,
  disbursedAmount: true,
  paymentMethodId: true,
  planKind: true,
  planFrequency: true,
  planInstallments: true,
  planInstallment: true,
  planTotal: true,
  planFirstDate: true,
  planFinalDate: true,
  planMonthlyRate: true,
  planVersion: true,
  createdAt: true,
  paymentMethod: { select: { id: true, name: true, type: true } },
  createdBy: { select: { id: true, name: true } },
  payments: { where: { isDeleted: false }, select: { amount: true, interest: true, kind: true, planVersion: true } },
  discounts: { where: { isDeleted: false }, select: { amount: true, planVersion: true } },
} satisfies Prisma.LoanSelect;

export const loanPaymentSelect = {
  id: true,
  loanId: true,
  paymentDate: true,
  amount: true,
  interest: true,
  kind: true,
  planVersion: true,
  notes: true,
  paymentMethodId: true,
  createdAt: true,
  paymentMethod: { select: { id: true, name: true, type: true } },
  createdBy: { select: { id: true, name: true } },
} satisfies Prisma.LoanPaymentSelect;

export type LoanPaymentRow = Prisma.LoanPaymentGetPayload<{ select: typeof loanPaymentSelect }>;

export const loanDiscountSelect = {
  id: true,
  discountDate: true,
  amount: true,
  reason: true,
  planVersion: true,
  createdAt: true,
  createdBy: { select: { id: true, name: true } },
} satisfies Prisma.LoanDiscountSelect;

export type LoanDiscountRow = Prisma.LoanDiscountGetPayload<{ select: typeof loanDiscountSelect }>;

export interface DeleteEffect {
  deleteNeedsPlan: boolean;
  deleteRemovesPlan: boolean;
}

const NO_EFFECT: DeleteEffect = { deleteNeedsPlan: false, deleteRemovesPlan: false };

export const toLoanDiscountView = (row: LoanDiscountRow, effect: DeleteEffect = NO_EFFECT): LoanDiscountView => ({
  id: row.id,
  discountDate: row.discountDate.toISOString().slice(0, 10),
  amount: row.amount.toNumber(),
  reason: row.reason,
  ...effect,
  createdBy: row.createdBy,
  createdAt: row.createdAt,
});

export const toLoanPaymentView = (
  row: LoanPaymentRow,
  receipts: PaymentReceiptRef[] = [],
  effect: DeleteEffect = NO_EFFECT,
): LoanPaymentView => ({
  id: row.id,
  kind: row.kind,
  ...effect,
  paymentDate: row.paymentDate.toISOString().slice(0, 10),
  amount: row.amount.toNumber(),
  interest: row.interest.toNumber(),
  capital: capitalCentsOf(row) / 100,
  paymentMethod: row.paymentMethod,
  notes: row.notes,
  receipts,
  createdBy: row.createdBy,
  createdAt: row.createdAt,
});

export type LoanRow = Prisma.LoanGetPayload<{ select: typeof loanSelect }>;

const dayOf = (date: Date) => date.toISOString().slice(0, 10);
const dateOf = (day: string) => new Date(`${day}T00:00:00.000Z`);
const lenderOf = (value: string) => value.trim().replace(/\s+/g, ' ');

const centsOf = (value: { toString(): string }) => Math.round(Number(value.toString()) * 100);

type PlanRow = Pick<LoanRow, 'principal' | 'planVersion' | 'payments' | 'discounts'>;

export function planCapitalCents(row: PlanRow, version = row.planVersion): number {
  const before = (event: { planVersion: number }) => event.planVersion < version;
  const paidBefore = row.payments.filter(before).reduce((total, payment) => total + capitalCentsOf(payment), 0);
  const discountedBefore = row.discounts.filter(before).reduce((total, discount) => total + centsOf(discount.amount), 0);
  return centsOf(row.principal) - paidBefore - discountedBefore;
}

const planPayments = (row: PlanRow) =>
  row.payments.filter((payment) => payment.kind === 'PAYMENT' && payment.planVersion === row.planVersion);

export interface PlanEvent {
  planVersion: number;
  replacedPlan: unknown;
}

export type PlanUndo = { restores: true; plan: LoanPlan | null } | { restores: false; needsPlan: boolean };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export function planOfSnapshot(value: unknown): LoanPlan | null {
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

function fittingPlan(plan: LoanPlan, capitalCents: number, loanDate: string): LoanPlan | null {
  const interestOnly = plan.kind === 'INTEREST_ONLY';
  try {
    return checkedPlan(
      {
        kind: plan.kind,
        frequency: plan.frequency,
        installments: plan.installments,
        installmentAmount: plan.installmentAmount,
        firstDate: plan.firstDate,
        finalDate: plan.finalDate ?? undefined,
        total: interestOnly ? undefined : plan.total,
        monthlyRate: plan.monthlyRate,
      },
      capitalCents / 100,
      loanDate,
    );
  } catch (error) {
    if (error instanceof RuleError) return null;
    throw error;
  }
}

export function planUndoOf(row: LoanRow, event: PlanEvent): PlanUndo {
  const previous = planOfSnapshot(event.replacedPlan);
  if (event.planVersion + 1 === row.planVersion && planPayments(row).length === 0) {
    if (!previous) return { restores: true, plan: null };
    const plan = fittingPlan(previous, planCapitalCents(row, event.planVersion), dayOf(row.loanDate));
    if (plan) return { restores: true, plan };
  }
  return { restores: false, needsPlan: previous !== null || planOfRow(row) !== null };
}

export function deleteEffectOf(row: LoanRow, event: PlanEvent): DeleteEffect {
  const undo = planUndoOf(row, event);
  if (!undo.restores) return { deleteNeedsPlan: undo.needsPlan, deleteRemovesPlan: false };
  return { deleteNeedsPlan: false, deleteRemovesPlan: undo.plan === null && planOfRow(row) !== null };
}

export function planOfRow(row: LoanRow): LoanPlan | null {
  if (!row.planFrequency || !row.planInstallments || !row.planInstallment || !row.planFirstDate) return null;
  const monthlyRate = row.planMonthlyRate ? row.planMonthlyRate.toNumber() : null;
  if (row.planKind === 'INTEREST_ONLY') {
    if (!row.planFinalDate) return null;
    return interestOnlyPlan(
      {
        frequency: row.planFrequency,
        installmentAmount: row.planInstallment.toNumber(),
        firstDate: dayOf(row.planFirstDate),
        finalDate: dayOf(row.planFinalDate),
        monthlyRate,
      },
      planCapitalCents(row) / 100,
    );
  }
  if (!row.planTotal) return null;
  return {
    kind: 'EQUAL',
    finalDate: null,
    frequency: row.planFrequency,
    installments: row.planInstallments,
    installmentAmount: row.planInstallment.toNumber(),
    total: row.planTotal.toNumber(),
    firstDate: dayOf(row.planFirstDate),
    monthlyRate,
  };
}

const paidOf = (row: LoanRow) => planPayments(row).reduce((total, payment) => total + centsOf(payment.amount), 0) / 100;

const interestPaidOf = (row: LoanRow) =>
  planPayments(row).reduce((total, payment) => total + centsOf(payment.interest), 0) / 100;

function installmentsOf(row: LoanRow, status: LoanStatus, now: Date): LoanInstallment[] {
  const plan = planOfRow(row);
  if (!plan) return [];
  return loanInstallments(
    plan,
    planCapitalCents(row) / 100,
    { paid: paidOf(row), interestPaid: interestPaidOf(row), status },
    businessDayKey(now),
  );
}

function planViewOf(row: LoanRow, status: LoanStatus, outstanding: number, now: Date): LoanPlanView | null {
  const plan = planOfRow(row);
  if (!plan) return null;
  const kind = plan.kind ?? 'EQUAL';
  const installments = installmentsOf(row, status, now);
  return {
    ...plan,
    kind,
    finalDate: plan.finalDate ?? null,
    ...planFigures(plan, planCapitalCents(row) / 100),
    capital: planCapitalCents(row) / 100,
    paid: paidOf(row),
    interestPaid: interestPaidOf(row),
    ...loanPlanStanding(installments, outstanding, kind),
    nextDue: nextDueOf(installments),
  };
}

export function toLoanView(row: LoanRow, now: Date = new Date()): LoanView {
  const figures = loanFigures({
    principal: row.principal,
    disbursedAmount: row.disbursedAmount,
    payments: row.payments,
    discounts: row.discounts.map((discount) => discount.amount),
  });
  const disbursement =
    row.disbursedOn && row.paymentMethod && row.disbursedAmount
      ? {
          date: dayOf(row.disbursedOn),
          paymentMethod: row.paymentMethod,
          amount: row.disbursedAmount.toNumber(),
          deducted: figures.deducted,
        }
      : null;
  return {
    id: row.id,
    lender: row.lender,
    principal: row.principal.toNumber(),
    loanDate: dayOf(row.loanDate),
    notes: row.notes,
    disbursement,
    capitalPaid: figures.capitalPaid,
    interestPaid: figures.interestPaid,
    discounted: figures.discounted,
    outstanding: figures.outstanding,
    planCapital: planCapitalCents(row) / 100,
    status: figures.status,
    canDelete: row.payments.length === 0 && row.discounts.length === 0 && committedCents(figures) === 0,
    plan: planViewOf(row, figures.status, figures.outstanding, now),
    createdBy: row.createdBy,
    createdAt: row.createdAt,
  };
}

export function pastDay(value: string | undefined, now: Date, invalid: string, future: string): string {
  const today = businessDayKey(now);
  if (value === undefined) return today;
  if (!isBusinessDay(value) || dayOf(dateOf(value)) !== value) throw new RuleError('INVALID', invalid);
  if (value > today) throw new RuleError('INVALID', future);
  return value;
}

function lenderText(value: string): string {
  const lender = lenderOf(value);
  if (!lender) throw new RuleError('INVALID', LENDER_MESSAGE);
  return lender;
}

async function assertUsableMethod(tx: Prisma.TransactionClient, organizationId: string, id: string): Promise<void> {
  const method = await tx.paymentMethod.findFirst({
    where: { id, organizationId, isDeleted: false, isActive: true },
    select: { type: true },
  });
  if (!method) throw new RuleError('INVALID', PAYMENT_METHOD_MESSAGE);
  if (method.type === 'CREDIT') throw new RuleError('INVALID', CREDIT_MESSAGE);
}

interface Disbursement {
  disbursedOn: string;
  paymentMethodId: string;
  disbursedCents: number;
}

function disbursementOf(input: DisbursementInput, principalCents: number, now: Date): Disbursement {
  const disbursedOn = pastDay(input.date, now, INVALID_DISBURSEMENT_DATE_MESSAGE, FUTURE_DISBURSEMENT_MESSAGE);
  const disbursedCents = input.amount === undefined ? principalCents : amountInCents(input.amount);
  return { disbursedOn, paymentMethodId: input.paymentMethodId, disbursedCents };
}

function assertDisbursementFits(disbursement: Disbursement | null, loanDate: string, principalCents: number): void {
  if (!disbursement) return;
  if (disbursement.disbursedCents > principalCents) throw new RuleError('INVALID', DISBURSED_OVER_PRINCIPAL_MESSAGE);
  if (disbursement.disbursedOn < loanDate) throw new RuleError('INVALID', DISBURSEMENT_BEFORE_LOAN_MESSAGE);
}

export const FINAL_DATE_REQUIRED_MESSAGE = 'Escribe la fecha final';
export const INSTALLMENTS_REQUIRED_MESSAGE = 'Escribe el número de cuotas';

function checkedInterestOnly(input: LoanPlanInput, principal: number, loanDate: string): LoanPlan {
  if (!input.finalDate) throw new RuleError('INVALID', FINAL_DATE_REQUIRED_MESSAGE);
  const plan = interestOnlyPlan(
    {
      frequency: input.frequency,
      installmentAmount: input.installmentAmount,
      firstDate: input.firstDate,
      finalDate: input.finalDate,
      monthlyRate: input.monthlyRate ?? null,
    },
    principal,
  );
  const problem = loanPlanProblem(plan, principal, loanDate);
  if (problem) throw new RuleError('INVALID', problem);
  return plan;
}

export function checkedPlan(input: LoanPlanInput, principal: number, loanDate: string): LoanPlan {
  if (input.kind === 'INTEREST_ONLY') return checkedInterestOnly(input, principal, loanDate);
  if (input.installments === undefined) throw new RuleError('INVALID', INSTALLMENTS_REQUIRED_MESSAGE);
  const plan: LoanPlan = {
    kind: 'EQUAL',
    finalDate: null,
    frequency: input.frequency,
    installments: input.installments,
    installmentAmount: input.installmentAmount,
    total:
      input.total ??
      planTotal({
        principal,
        frequency: input.frequency,
        installments: input.installments,
        installmentAmount: input.installmentAmount,
        monthlyRate: input.monthlyRate ?? null,
      }),
    firstDate: input.firstDate,
    monthlyRate: input.monthlyRate ?? null,
  };
  const problem = loanPlanProblem(plan, principal, loanDate);
  if (problem) throw new RuleError('INVALID', problem);
  return plan;
}

export const planData = (plan: LoanPlan | null) => ({
  planKind: plan ? (plan.kind ?? 'EQUAL') : null,
  planFrequency: plan?.frequency ?? null,
  planInstallments: plan?.installments ?? null,
  planInstallment: plan?.installmentAmount ?? null,
  planTotal: plan && plan.kind !== 'INTEREST_ONLY' ? plan.total : null,
  planFirstDate: plan ? dateOf(plan.firstDate) : null,
  planFinalDate: plan?.finalDate ? dateOf(plan.finalDate) : null,
  planMonthlyRate: plan?.monthlyRate ?? null,
});

export const planAuditValues = (lender: string, plan: LoanPlan) => ({
  lender,
  kind: plan.kind ?? 'EQUAL',
  frequency: plan.frequency,
  installments: plan.installments,
  installmentAmount: plan.installmentAmount,
  total: plan.total,
  firstDate: plan.firstDate,
  finalDate: plan.finalDate ?? null,
  monthlyRate: plan.monthlyRate,
});

interface LoanValues {
  lender: string;
  principal: number;
  loanDate: string;
  notes: string | null;
  disbursedOn: string | null;
  paymentMethodId: string | null;
  disbursedAmount: number | null;
}

const valuesOf = (view: LoanView): LoanValues => ({
  lender: view.lender,
  principal: view.principal,
  loanDate: view.loanDate,
  notes: view.notes,
  disbursedOn: view.disbursement?.date ?? null,
  paymentMethodId: view.disbursement?.paymentMethod.id ?? null,
  disbursedAmount: view.disbursement?.amount ?? null,
});

const dataOf = (values: LoanValues) => ({
  lender: values.lender,
  principal: values.principal,
  loanDate: dateOf(values.loanDate),
  notes: values.notes,
  disbursedOn: values.disbursedOn ? dateOf(values.disbursedOn) : null,
  paymentMethodId: values.paymentMethodId,
  disbursedAmount: values.disbursedAmount,
});

export async function recordLoan(
  tx: Prisma.TransactionClient,
  actor: Actor,
  input: NewLoan,
  now: Date = new Date(),
): Promise<LoanView> {
  assertOwner(actor);
  const { organizationId } = actor;
  const lender = lenderText(input.lender);
  const principalCents = amountInCents(input.principal);
  const loanDate = pastDay(input.loanDate, now, INVALID_LOAN_DATE_MESSAGE, FUTURE_LOAN_DATE_MESSAGE);
  const disbursement = input.disbursement ? disbursementOf(input.disbursement, principalCents, now) : null;
  assertDisbursementFits(disbursement, loanDate, principalCents);
  const plan = input.plan ? checkedPlan(input.plan, principalCents / 100, loanDate) : null;
  if (disbursement) await assertUsableMethod(tx, organizationId, disbursement.paymentMethodId);

  const values: LoanValues = {
    lender,
    principal: principalCents / 100,
    loanDate,
    notes: input.notes?.trim() || null,
    disbursedOn: disbursement?.disbursedOn ?? null,
    paymentMethodId: disbursement?.paymentMethodId ?? null,
    disbursedAmount: disbursement ? disbursement.disbursedCents / 100 : null,
  };
  const row = await tx.loan.create({
    data: { organizationId, createdById: actor.userId, ...dataOf(values), ...planData(plan) },
    select: loanSelect,
  });
  await audit(tx, actor, 'loan.created', { targetType: 'loan', targetId: row.id, newValues: { ...values } });
  if (plan) {
    await audit(tx, actor, 'loan_plan.created', {
      targetType: 'loan',
      targetId: row.id,
      newValues: planAuditValues(lender, plan),
    });
  }
  return toLoanView(row, now);
}

export async function lockLoan(tx: Prisma.TransactionClient, actor: Actor, id: string): Promise<LoanRow> {
  if (!UUID.test(id)) throw new RuleError('NOT_FOUND', NOT_FOUND_MESSAGE);
  const [locked] = await tx.$queryRaw<{ id: string }[]>`
    SELECT id::text AS id FROM loans
    WHERE id = ${id}::uuid AND organization_id = ${actor.organizationId}::uuid AND is_deleted = false
    FOR UPDATE`;
  if (!locked) throw new RuleError('NOT_FOUND', NOT_FOUND_MESSAGE);
  return tx.loan.findFirstOrThrow({
    where: { id, organizationId: actor.organizationId, isDeleted: false },
    select: loanSelect,
  });
}

export async function updateLoan(
  tx: Prisma.TransactionClient,
  actor: Actor,
  id: string,
  changes: LoanChanges,
  now: Date = new Date(),
): Promise<LoanView> {
  assertOwner(actor);
  if (Object.values(changes).every((value) => value === undefined)) throw new RuleError('INVALID', NO_CHANGES_MESSAGE);
  const locked = await lockLoan(tx, actor, id);
  const current = toLoanView(locked, now);
  const before = valuesOf(current);

  const lender = changes.lender === undefined ? before.lender : lenderText(changes.lender);
  const principalCents =
    changes.principal === undefined ? Math.round(before.principal * 100) : amountInCents(changes.principal);
  const loanDate =
    changes.loanDate === undefined
      ? before.loanDate
      : pastDay(changes.loanDate, now, INVALID_LOAN_DATE_MESSAGE, FUTURE_LOAN_DATE_MESSAGE);
  const notes = changes.notes === undefined ? before.notes : changes.notes?.trim() || null;

  let disbursement: Disbursement | null =
    before.disbursedOn && before.paymentMethodId && before.disbursedAmount !== null
      ? {
          disbursedOn: before.disbursedOn,
          paymentMethodId: before.paymentMethodId,
          disbursedCents: Math.round(before.disbursedAmount * 100),
        }
      : null;
  if (changes.disbursement === null) disbursement = null;
  else if (changes.disbursement) disbursement = disbursementOf(changes.disbursement, principalCents, now);

  if (principalCents < committedCents(current)) throw new RuleError('INVALID', PRINCIPAL_BELOW_COMMITTED_MESSAGE);
  const plan = planOfRow(locked);
  const planCapital = planCapitalCents(locked) + principalCents - centsOf(locked.principal);
  if (plan && plan.kind !== 'INTEREST_ONLY' && planCapital > Math.round(plan.total * 100)) throw new RuleError('INVALID', BELOW_PRINCIPAL_MESSAGE);
  if (plan && plan.firstDate < loanDate) throw new RuleError('INVALID', FIRST_DATE_BEFORE_LOAN_MESSAGE);
  assertDisbursementFits(disbursement, loanDate, principalCents);
  if (disbursement && disbursement.paymentMethodId !== before.paymentMethodId) {
    await assertUsableMethod(tx, actor.organizationId, disbursement.paymentMethodId);
  }

  const after: LoanValues = {
    lender,
    principal: principalCents / 100,
    loanDate,
    notes,
    disbursedOn: disbursement?.disbursedOn ?? null,
    paymentMethodId: disbursement?.paymentMethodId ?? null,
    disbursedAmount: disbursement ? disbursement.disbursedCents / 100 : null,
  };
  const keys = (Object.keys(before) as (keyof LoanValues)[]).filter((key) => before[key] !== after[key]);
  if (!keys.length) return current;

  const row = await tx.loan.update({ where: { id }, data: dataOf(after), select: loanSelect });
  const pick = (values: LoanValues) => Object.fromEntries(keys.map((key) => [key, values[key]]));
  await audit(tx, actor, 'loan.updated', {
    targetType: 'loan',
    targetId: id,
    oldValues: pick(before),
    newValues: pick(after),
  });
  return toLoanView(row, now);
}

export async function deleteLoan(tx: Prisma.TransactionClient, actor: Actor, id: string): Promise<void> {
  assertOwner(actor);
  const locked = await lockLoan(tx, actor, id);
  const current = toLoanView(locked);
  if (locked.discounts.length > 0) throw new RuleError('CONFLICT', HAS_DISCOUNTS_MESSAGE);
  if (!current.canDelete) throw new RuleError('CONFLICT', HAS_PAYMENTS_MESSAGE);
  await tx.loan.update({ where: { id }, data: { isDeleted: true, deletedAt: new Date() } });
  await audit(tx, actor, 'loan.deleted', { targetType: 'loan', targetId: id, oldValues: { ...valuesOf(current) } });
}

type LoanDb = Pick<PrismaClient, 'loan'>;

const NEWEST_FIRST: Prisma.LoanOrderByWithRelationInput[] = [{ loanDate: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }];

async function loadLoans(db: LoanDb, actor: Actor, now: Date) {
  assertOwner(actor);
  const rows = await db.loan.findMany({
    where: { organizationId: actor.organizationId, isDeleted: false },
    select: loanSelect,
    orderBy: NEWEST_FIRST,
  });
  const views = rows.map((row) => toLoanView(row, now));
  const due = dueLoansOf(rows, views, now);
  return { views, summary: { ...loansSummary(views), ...loansDue(due, now) } };
}

function dueLoansOf(rows: LoanRow[], views: LoanView[], now: Date): DueLoan[] {
  return rows.flatMap((row, index): DueLoan[] => {
    const view = views[index]!;
    const plan = planOfRow(row);
    if (view.status !== 'OPEN' || !plan) return [];
    return [{ id: view.id, lender: view.lender, frequency: plan.frequency, installments: installmentsOf(row, view.status, now) }];
  });
}

export async function loadDueLoans(db: LoanDb, organizationId: string, now: Date): Promise<DueLoan[]> {
  const rows = await db.loan.findMany({
    where: { organizationId, isDeleted: false },
    select: loanSelect,
    orderBy: NEWEST_FIRST,
  });
  return dueLoansOf(rows, rows.map((row) => toLoanView(row, now)), now);
}

export async function getLoansSummary(db: LoanDb, actor: Actor, now: Date = new Date()): Promise<LoanListSummary> {
  return (await loadLoans(db, actor, now)).summary;
}

export async function listLoans(db: LoanDb, actor: Actor, now: Date = new Date()): Promise<LoanList> {
  const { views, summary } = await loadLoans(db, actor, now);
  const open = views.filter((loan) => loan.status === 'OPEN');
  const overdue = open.filter((loan) => (loan.plan?.overdue ?? 0) > 0).sort((a, b) => b.plan!.overdue - a.plan!.overdue);
  return {
    summary,
    data: [...overdue, ...open.filter((loan) => !((loan.plan?.overdue ?? 0) > 0)), ...views.filter((loan) => loan.status === 'PAID')],
  };
}

export async function getLoan(
  db: LoanDb & Pick<PrismaClient, 'loanPayment' | 'loanDiscount' | 'paymentReceiptLink'>,
  actor: Actor,
  id: string,
): Promise<LoanDetail> {
  assertOwner(actor);
  if (!UUID.test(id)) throw new RuleError('NOT_FOUND', NOT_FOUND_MESSAGE);
  const row = await db.loan.findFirst({
    where: { id, organizationId: actor.organizationId, isDeleted: false },
    select: loanSelect,
  });
  if (!row) throw new RuleError('NOT_FOUND', NOT_FOUND_MESSAGE);
  const payments = await db.loanPayment.findMany({
    where: { loanId: id, organizationId: actor.organizationId, isDeleted: false },
    select: { ...loanPaymentSelect, replacedPlan: true },
    orderBy: [{ paymentDate: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
  });
  const discounts = await db.loanDiscount.findMany({
    where: { loanId: id, organizationId: actor.organizationId, isDeleted: false },
    select: { ...loanDiscountSelect, replacedPlan: true },
    orderBy: [{ discountDate: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
  });
  const [onLoan, onPayments] = await Promise.all([
    receiptsOfPayments(db, actor.organizationId, [id], 'LOAN'),
    receiptsOfPayments(db, actor.organizationId, payments.map((payment) => payment.id), 'LOAN_PAYMENT'),
  ]);
  const view = toLoanView(row);
  return {
    ...view,
    receipts: onLoan.get(id) ?? [],
    payments: payments.map((payment) =>
      toLoanPaymentView(payment, onPayments.get(payment.id) ?? [], payment.kind === 'PREPAYMENT' ? deleteEffectOf(row, payment) : undefined),
    ),
    discounts: discounts.map((discount) => toLoanDiscountView(discount, deleteEffectOf(row, discount))),
    installments: installmentsOf(row, view.status, new Date()),
  };
}

export async function suggestLenders(db: LoanDb, actor: Actor, query: string | undefined): Promise<LenderSuggestion[]> {
  assertOwner(actor);
  const groups = await db.loan.groupBy({
    by: ['lender'],
    where: { organizationId: actor.organizationId, isDeleted: false },
    _count: { _all: true },
  });
  const wanted = foldName(query ?? '');
  return groups
    .filter((group) => foldName(group.lender).includes(wanted))
    .map((group) => ({ name: group.lender, loans: group._count._all }))
    .sort((a, b) => b.loans - a.loans || a.name.localeCompare(b.name, 'es'))
    .slice(0, MAX_LENDER_SUGGESTIONS);
}

export type LoanMovementKind = LoanPaymentKind | 'DISCOUNT';

export interface LoanMovementRow {
  loanId: string;
  lender: string;
  loanDate: string;
  principal: number;
  kind: LoanMovementKind;
  date: string;
  paymentMethod: string | null;
  amount: number;
  capital: number;
  interest: number;
  notes: string | null;
}

export interface LoanExportData {
  summary: LoanListSummary;
  loans: LoanView[];
  movements: LoanMovementRow[];
}

export async function getLoanExportData(
  db: LoanDb & Pick<PrismaClient, 'loanPayment' | 'loanDiscount'>,
  actor: Actor,
  now: Date = new Date(),
): Promise<LoanExportData> {
  const { summary, data } = await listLoans(db, actor, now);
  const byId = new Map(data.map((loan) => [loan.id, loan]));
  const where = { organizationId: actor.organizationId, isDeleted: false, loanId: { in: [...byId.keys()] } };
  const [payments, discounts] = await Promise.all([
    db.loanPayment.findMany({ where, select: loanPaymentSelect }),
    db.loanDiscount.findMany({ where, select: { ...loanDiscountSelect, loanId: true } }),
  ]);
  const rows = [
    ...payments.map((payment) => ({
      createdAt: payment.createdAt,
      movement: {
        loanId: payment.loanId,
        lender: byId.get(payment.loanId)!.lender,
        loanDate: byId.get(payment.loanId)!.loanDate,
        principal: byId.get(payment.loanId)!.principal,
        kind: payment.kind,
        date: dayOf(payment.paymentDate),
        paymentMethod: payment.paymentMethod.name,
        amount: payment.amount.toNumber(),
        capital: capitalCentsOf(payment) / 100,
        interest: payment.interest.toNumber(),
        notes: payment.notes,
      } satisfies LoanMovementRow,
    })),
    ...discounts.map((discount) => ({
      createdAt: discount.createdAt,
      movement: {
        loanId: discount.loanId,
        lender: byId.get(discount.loanId)!.lender,
        loanDate: byId.get(discount.loanId)!.loanDate,
        principal: byId.get(discount.loanId)!.principal,
        kind: 'DISCOUNT',
        date: dayOf(discount.discountDate),
        paymentMethod: null,
        amount: discount.amount.toNumber(),
        capital: discount.amount.toNumber(),
        interest: 0,
        notes: discount.reason,
      } satisfies LoanMovementRow,
    })),
  ];
  rows.sort(
    (a, b) =>
      b.movement.date.localeCompare(a.movement.date) ||
      b.createdAt.getTime() - a.createdAt.getTime() ||
      a.movement.lender.localeCompare(b.movement.lender, 'es'),
  );
  return { summary, loans: data, movements: rows.map((row) => row.movement) };
}
