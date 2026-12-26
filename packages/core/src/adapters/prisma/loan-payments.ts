import type { Prisma } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { RuleError } from '../../domain/errors.js';
import { amountInCents } from '../../domain/money-amount.js';
import { assertOwner } from '../../domain/owner-only.js';
import { audit, auditChanges } from './audit.js';
import { receiptsOfPayments } from './payment-receipts.js';
import {
  planAfter,
  PREPAYMENT_WORDING,
  reloadLoan as reloadLoanAt,
  replacePlan,
  snapshotOf,
  undoPlanEvent,
  type PlanAfterUndo,
} from './loan-adjustments.js';
import {
  lockLoan,
  loanPaymentSelect,
  planOfRow,
  type LoanPlanInput,
  loanSelect,
  pastDay,
  toLoanPaymentView,
  toLoanView,
  type LoanPaymentView,
  type LoanRow,
  type LoanView,
} from './loans.js';

export const FUTURE_DATE_MESSAGE = 'La fecha del pago no puede ser futura';
export const INVALID_DATE_MESSAGE = 'La fecha del pago no es válida';
export const INTEREST_OVER_AMOUNT_MESSAGE = 'Los intereses no pueden superar el monto del pago';
export const CREDIT_MESSAGE = 'Un pago de préstamo no se hace a crédito';
export const PAYMENT_METHOD_MESSAGE = 'El medio de pago no existe o está inactivo';
export const PAYMENT_NOT_FOUND_MESSAGE = 'El pago no existe';
export const NO_CHANGES_MESSAGE = 'Envía lo que quieres cambiar';
export const NEGATIVE_INTEREST_MESSAGE = 'Los intereses no pueden ser negativos';
export const INTEREST_DECIMALS_MESSAGE = 'Los intereses admiten como mucho dos decimales';
export const FUTURE_PREPAYMENT_MESSAGE = 'La fecha del abono no puede ser futura';
export const INVALID_PREPAYMENT_DATE_MESSAGE = 'La fecha del abono no es válida';
export const PREPAYMENT_AMOUNT_MESSAGE = 'El monto de un abono no se corrige: bórralo y anótalo otra vez';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const pesos = (cents: number) => `$ ${(cents / 100).toLocaleString('es-CO')}`;
const capitalOverMessage = (cents: number) => `La parte de capital supera el capital que debes: ${pesos(cents)}`;
const staleOutstandingMessage = (cents: number) => `El capital que debes cambió: ahora es ${pesos(cents)}`;

function interestInCents(interest: number | undefined): number {
  if (interest === undefined) return 0;
  if (!Number.isFinite(interest) || interest < 0) throw new RuleError('INVALID', NEGATIVE_INTEREST_MESSAGE);
  const fixed = interest.toFixed(2);
  if (Number(fixed) !== interest) throw new RuleError('INVALID', INTEREST_DECIMALS_MESSAGE);
  return Math.round(Number(fixed) * 100);
}

export interface NewLoanPayment {
  amount: number;
  interest?: number | undefined;
  paymentDate?: string | undefined;
  paymentMethodId: string;
  notes?: string | null | undefined;
  payOff?: boolean | undefined;
}

export interface NewLoanPrepayment {
  amount: number;
  paymentDate?: string | undefined;
  paymentMethodId: string;
  notes?: string | null | undefined;
  plan?: LoanPlanInput | null | undefined;
}

export interface LoanPaymentChanges {
  amount?: number | undefined;
  interest?: number | undefined;
  paymentDate?: string | undefined;
  paymentMethodId?: string | undefined;
  notes?: string | null | undefined;
}

export interface LoanPaymentResult {
  payment: LoanPaymentView;
  loan: LoanView;
}

const dateOf = (day: string) => new Date(`${day}T00:00:00.000Z`);
const paymentDay = (value: string | undefined, now: Date) => pastDay(value, now, INVALID_DATE_MESSAGE, FUTURE_DATE_MESSAGE);
const centsOf = (value: { toString(): string }) => Math.round(Number(value.toString()) * 100);

export async function assertPayableMethod(tx: Prisma.TransactionClient, organizationId: string, id: string): Promise<void> {
  const method = await tx.paymentMethod.findFirst({
    where: { id, organizationId, isDeleted: false, isActive: true },
    select: { type: true },
  });
  if (!method) throw new RuleError('INVALID', PAYMENT_METHOD_MESSAGE);
  if (method.type === 'CREDIT') throw new RuleError('INVALID', CREDIT_MESSAGE);
}

function splitOf(amountCents: number, interestCents: number): number {
  if (interestCents > amountCents) throw new RuleError('INVALID', INTEREST_OVER_AMOUNT_MESSAGE);
  return amountCents - interestCents;
}

const outstandingCentsOf = (loan: LoanRow) => Math.round(toLoanView(loan).outstanding * 100);

async function reloadLoan(tx: Prisma.TransactionClient, actor: Actor, id: string): Promise<LoanView> {
  const row = await tx.loan.findFirstOrThrow({
    where: { id, organizationId: actor.organizationId },
    select: loanSelect,
  });
  return toLoanView(row);
}

interface AuditedPayment {
  paymentDate: string;
  amount: number;
  interest: number;
  capital: number;
  paymentMethodId: string;
  notes: string | null;
}

export async function recordLoanPayment(
  tx: Prisma.TransactionClient,
  actor: Actor,
  loanId: string,
  input: NewLoanPayment,
  now: Date = new Date(),
): Promise<LoanPaymentResult> {
  assertOwner(actor);
  const { organizationId } = actor;
  const paymentDate = paymentDay(input.paymentDate, now);
  const amountCents = amountInCents(input.amount);
  const interestCents = interestInCents(input.interest);
  const capitalCents = splitOf(amountCents, interestCents);

  await assertPayableMethod(tx, organizationId, input.paymentMethodId);

  const loan = await lockLoan(tx, actor, loanId);
  const outstanding = outstandingCentsOf(loan);
  if (input.payOff && capitalCents !== outstanding) throw new RuleError('CONFLICT', staleOutstandingMessage(outstanding));
  if (capitalCents > outstanding) throw new RuleError('INVALID', capitalOverMessage(outstanding));

  const values: AuditedPayment = {
    paymentDate,
    amount: amountCents / 100,
    interest: interestCents / 100,
    capital: capitalCents / 100,
    paymentMethodId: input.paymentMethodId,
    notes: input.notes?.trim() || null,
  };
  const row = await tx.loanPayment.create({
    data: {
      organizationId,
      loanId: loan.id,
      paymentDate: dateOf(paymentDate),
      amount: values.amount,
      interest: values.interest,
      paymentMethodId: values.paymentMethodId,
      notes: values.notes,
      planVersion: loan.planVersion,
      createdById: actor.userId,
    },
    select: loanPaymentSelect,
  });
  await audit(tx, actor, 'loan_payment.created', {
    targetType: 'loan_payment',
    targetId: row.id,
    newValues: { loanId: loan.id, lender: loan.lender, ...values, ...(input.payOff ? { payOff: true } : {}) },
  });
  return { payment: toLoanPaymentView(row), loan: await reloadLoan(tx, actor, loan.id) };
}

export async function recordLoanPrepayment(
  tx: Prisma.TransactionClient,
  actor: Actor,
  loanId: string,
  input: NewLoanPrepayment,
  now: Date = new Date(),
): Promise<LoanPaymentResult> {
  assertOwner(actor);
  const { organizationId } = actor;
  const paymentDate = pastDay(input.paymentDate, now, INVALID_PREPAYMENT_DATE_MESSAGE, FUTURE_PREPAYMENT_MESSAGE);
  const amountCents = amountInCents(input.amount);
  await assertPayableMethod(tx, organizationId, input.paymentMethodId);

  const loan = await lockLoan(tx, actor, loanId);
  const outstanding = outstandingCentsOf(loan);
  if (amountCents > outstanding) throw new RuleError('INVALID', `El abono supera el capital que debes: ${pesos(outstanding)}`);
  const plan = planAfter(loan, outstanding - amountCents, input.plan, PREPAYMENT_WORDING);

  const values = {
    loanId: loan.id,
    lender: loan.lender,
    paymentDate,
    amount: amountCents / 100,
    paymentMethodId: input.paymentMethodId,
    notes: input.notes?.trim() || null,
  };
  const row = await tx.loanPayment.create({
    data: {
      organizationId,
      loanId: loan.id,
      kind: 'PREPAYMENT',
      planVersion: loan.planVersion,
      replacedPlan: snapshotOf(planOfRow(loan)),
      paymentDate: dateOf(paymentDate),
      amount: values.amount,
      interest: 0,
      paymentMethodId: values.paymentMethodId,
      notes: values.notes,
      createdById: actor.userId,
    },
    select: loanPaymentSelect,
  });
  await audit(tx, actor, 'loan_prepayment.created', { targetType: 'loan_payment', targetId: row.id, newValues: values });
  await replacePlan(tx, actor, loan, plan);
  return { payment: toLoanPaymentView(row), loan: await reloadLoanAt(tx, actor, loan.id, now) };
}

async function lockPayment(tx: Prisma.TransactionClient, actor: Actor, loanId: string, paymentId: string) {
  const loan = await lockLoan(tx, actor, loanId);
  if (!UUID.test(paymentId)) throw new RuleError('NOT_FOUND', PAYMENT_NOT_FOUND_MESSAGE);
  const payment = await tx.loanPayment.findFirst({
    where: { id: paymentId, loanId: loan.id, organizationId: actor.organizationId, isDeleted: false },
    select: loanPaymentSelect,
  });
  if (!payment) throw new RuleError('NOT_FOUND', PAYMENT_NOT_FOUND_MESSAGE);
  return { loan, payment };
}

export async function updateLoanPayment(
  tx: Prisma.TransactionClient,
  actor: Actor,
  loanId: string,
  paymentId: string,
  changes: LoanPaymentChanges,
  now: Date = new Date(),
): Promise<LoanPaymentResult> {
  assertOwner(actor);
  if (Object.values(changes).every((value) => value === undefined)) throw new RuleError('INVALID', NO_CHANGES_MESSAGE);
  const changedInterest = changes.interest === undefined ? undefined : interestInCents(changes.interest);
  const { loan, payment } = await lockPayment(tx, actor, loanId, paymentId);
  const onPayment = (await receiptsOfPayments(tx, actor.organizationId, [payment.id], 'LOAN_PAYMENT')).get(payment.id) ?? [];
  const current = toLoanPaymentView(payment, onPayment);

  const paymentDate =
    changes.paymentDate === undefined || changes.paymentDate === current.paymentDate
      ? current.paymentDate
      : paymentDay(changes.paymentDate, now);

  const currentAmount = centsOf(payment.amount);
  const currentInterest = centsOf(payment.interest);
  const amountCents = changes.amount === undefined ? currentAmount : amountInCents(changes.amount);
  const interestCents = changedInterest ?? currentInterest;
  if (payment.kind === 'PREPAYMENT' && (amountCents !== currentAmount || interestCents !== currentInterest)) {
    throw new RuleError('INVALID', PREPAYMENT_AMOUNT_MESSAGE);
  }
  const currentCapital = currentAmount - currentInterest;
  let capitalCents = currentCapital;
  if (amountCents !== currentAmount || interestCents !== currentInterest) {
    capitalCents = splitOf(amountCents, interestCents);
    const room = outstandingCentsOf(loan) + currentCapital;
    if (capitalCents > currentCapital && capitalCents > room) throw new RuleError('INVALID', capitalOverMessage(room));
  }

  const paymentMethodId = changes.paymentMethodId ?? payment.paymentMethodId;
  if (paymentMethodId !== payment.paymentMethodId) await assertPayableMethod(tx, actor.organizationId, paymentMethodId);

  const notes = changes.notes === undefined ? current.notes : changes.notes?.trim() || null;
  const diff = auditChanges(
    {
      paymentDate: current.paymentDate,
      amount: currentAmount / 100,
      interest: currentInterest / 100,
      paymentMethodId: payment.paymentMethodId,
      notes: current.notes,
    },
    { paymentDate, amount: amountCents / 100, interest: interestCents / 100, paymentMethodId, notes },
  );
  if (!diff) return { payment: current, loan: toLoanView(loan) };
  const event = payment.kind === 'PREPAYMENT' ? 'loan_prepayment.updated' : 'loan_payment.updated';

  const row = await tx.loanPayment.update({
    where: { id: payment.id },
    data: {
      paymentDate: dateOf(paymentDate),
      amount: amountCents / 100,
      interest: interestCents / 100,
      paymentMethodId,
      notes,
    },
    select: loanPaymentSelect,
  });
  await audit(tx, actor, event, { targetType: 'loan_payment', targetId: payment.id, ...diff });
  return { payment: toLoanPaymentView(row, onPayment), loan: await reloadLoan(tx, actor, loan.id) };
}

export async function deleteLoanPayment(
  tx: Prisma.TransactionClient,
  actor: Actor,
  loanId: string,
  paymentId: string,
  input: PlanAfterUndo = {},
): Promise<LoanView> {
  assertOwner(actor);
  const { loan, payment } = await lockPayment(tx, actor, loanId, paymentId);
  if (payment.kind === 'PREPAYMENT') {
    const { replacedPlan } = await tx.loanPayment.findUniqueOrThrow({ where: { id: payment.id }, select: { replacedPlan: true } });
    await undoPlanEvent(tx, actor, loan, { planVersion: payment.planVersion, replacedPlan, capitalCents: centsOf(payment.amount) }, input);
  }
  await tx.loanPayment.update({ where: { id: payment.id }, data: { isDeleted: true, deletedAt: new Date() } });
  const view = toLoanPaymentView(payment);
  await audit(tx, actor, payment.kind === 'PREPAYMENT' ? 'loan_prepayment.deleted' : 'loan_payment.deleted', {
    targetType: 'loan_payment',
    targetId: payment.id,
    oldValues: {
      loanId: loan.id,
      lender: loan.lender,
      paymentDate: view.paymentDate,
      amount: view.amount,
      interest: view.interest,
      capital: view.capital,
      paymentMethodId: payment.paymentMethodId,
      notes: view.notes,
    },
  });
  return reloadLoan(tx, actor, loan.id);
}
