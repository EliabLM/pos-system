import type { LoanPlanRequest, RecordLoanDiscountRequest, RecordLoanPrepaymentRequest } from '@pos/dto-types';
import { formatLoanMoney } from './loan-format';
import { planDraftOf, type PlanDraft, type PlanLike } from './loan-plan-draft';

export type AdjustmentKind = 'prepayment' | 'discount';

export interface AdjustmentDraft {
  amount: number;
  paymentDate: string;
  paymentMethodId: string;
  reason: string;
  notes: string;
}

export type AdjustmentErrors = Record<'amount' | 'paymentDate' | 'paymentMethodId' | 'reason', string | null>;

interface PlanSource extends PlanLike {
  capital: number;
  installmentCapital: number;
  nextInstallment: { dueDate: string } | null;
}

const cents = (value: number) => Math.round(value * 100);

export const emptyAdjustmentDraft = (today: string): AdjustmentDraft => ({
  amount: NaN,
  paymentDate: today,
  paymentMethodId: '',
  reason: '',
  notes: '',
});

export const leftAfter = (outstanding: number, amount: number): number =>
  Number.isNaN(amount) || amount <= 0 ? outstanding : Math.max(cents(outstanding) - cents(amount), 0) / 100;

function sizedTo(plan: PlanSource, capital: number): PlanDraft {
  const draft = { ...planDraftOf(plan), monthlyRate: NaN };
  if (plan.kind === 'INTEREST_ONLY') {
    const interest = plan.capital > 0 ? Math.round((plan.installmentAmount * capital) / plan.capital) : plan.installmentAmount;
    return { ...draft, installmentAmount: interest };
  }
  if (plan.installmentCapital <= 0) return draft;
  return { ...draft, installments: Math.max(Math.ceil(cents(capital) / cents(plan.installmentCapital)), 1) };
}

export const remainingPlanDraft = (loan: { plan: PlanSource }, left: number, today: string): PlanDraft => ({
  ...sizedTo(loan.plan, left),
  firstDate: loan.plan.nextInstallment?.dueDate ?? today,
});

export const undoPlanDraft = (plan: PlanSource, capital: number): PlanDraft => sizedTo(plan, capital);

const WORDS: Record<AdjustmentKind, { missing: string; over: string }> = {
  prepayment: { missing: 'Escribe el monto del abono.', over: 'El abono supera el capital que debes' },
  discount: { missing: 'Escribe el monto de la rebaja.', over: 'La rebaja supera el capital que debes' },
};

export function adjustmentErrors(
  draft: AdjustmentDraft,
  kind: AdjustmentKind,
  outstanding: number,
  today: string,
): AdjustmentErrors {
  const words = WORDS[kind];
  let amount: string | null = null;
  if (Number.isNaN(draft.amount) || draft.amount <= 0) amount = words.missing;
  else if (cents(draft.amount) > cents(outstanding)) amount = `${words.over}: ${formatLoanMoney(outstanding)}`;
  return {
    amount,
    paymentDate: !draft.paymentDate ? 'Escoge la fecha.' : draft.paymentDate > today ? 'La fecha no puede ser futura.' : null,
    paymentMethodId: kind === 'prepayment' && !draft.paymentMethodId ? 'Escoge el medio de pago.' : null,
    reason: kind === 'discount' && !draft.reason.trim() ? 'Escribe el motivo de la rebaja.' : null,
  };
}

export function adjustmentRequest(
  draft: AdjustmentDraft,
  kind: 'prepayment',
  plan: LoanPlanRequest | null,
): RecordLoanPrepaymentRequest;
export function adjustmentRequest(
  draft: AdjustmentDraft,
  kind: 'discount',
  plan: LoanPlanRequest | null,
): RecordLoanDiscountRequest;
export function adjustmentRequest(
  draft: AdjustmentDraft,
  kind: AdjustmentKind,
  plan: LoanPlanRequest | null,
): RecordLoanPrepaymentRequest | RecordLoanDiscountRequest {
  const withPlan = plan ? { plan } : {};
  if (kind === 'discount') {
    return { amount: draft.amount, discountDate: draft.paymentDate, reason: draft.reason.trim(), ...withPlan };
  }
  const notes = draft.notes.trim();
  return {
    amount: draft.amount,
    paymentDate: draft.paymentDate,
    paymentMethodId: draft.paymentMethodId,
    ...(notes ? { notes } : {}),
    ...withPlan,
  };
}
