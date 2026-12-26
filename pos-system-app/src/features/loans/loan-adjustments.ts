import type { LoanDetail, LoanPlanRequest, RecordLoanDiscountRequest, RecordLoanPrepaymentRequest } from '@pos/dto-types';

import { typedAmount, typedDay } from '../expenses/format';
import { parseAmount } from '../shift/format';
import { parseDay } from '../shift/parse-day';
import { loanMoney } from './loan-draft';
import { planDraftOf, type PlanDraft } from './loan-plan-draft';

export type AdjustmentKind = 'prepayment' | 'discount';

export interface AdjustmentDraft {
  amount: string;
  paymentDate: string;
  paymentMethodId: string;
  reason: string;
  notes: string;
}

export type AdjustmentErrors = Record<'amount' | 'paymentDate' | 'paymentMethodId' | 'reason', string | null>;

type PlanSource = NonNullable<LoanDetail['plan']>;

const cents = (value: number) => Math.round(value * 100);

export const emptyAdjustmentDraft = (today: string): AdjustmentDraft => ({
  amount: '',
  paymentDate: typedDay(today),
  paymentMethodId: '',
  reason: '',
  notes: '',
});

export function leftAfter(outstanding: number, typed: string): number {
  const amount = parseAmount(typed);
  return amount === null || amount <= 0 ? outstanding : Math.max(cents(outstanding) - cents(amount), 0) / 100;
}

function sizedTo(plan: PlanSource, capital: number): PlanDraft {
  const draft = { ...planDraftOf(plan), monthlyRate: '' };
  if (plan.kind === 'INTEREST_ONLY') {
    const interest = plan.capital > 0 ? Math.round((plan.installmentAmount * capital) / plan.capital) : plan.installmentAmount;
    return { ...draft, installmentAmount: typedAmount.format(interest) };
  }
  if (plan.installmentCapital <= 0) return draft;
  return { ...draft, installments: String(Math.max(Math.ceil(cents(capital) / cents(plan.installmentCapital)), 1)) };
}

export const remainingPlanDraft = (plan: PlanSource, left: number, today: string): PlanDraft => ({
  ...sizedTo(plan, left),
  firstDate: typedDay(plan.nextInstallment?.dueDate ?? today),
});

export const undoPlanDraft = (plan: PlanSource, capital: number): PlanDraft => sizedTo(plan, capital);

const WORDS: Record<AdjustmentKind, { missing: string; over: string }> = {
  prepayment: { missing: 'Escribe el monto del abono.', over: 'El abono supera el capital que debes' },
  discount: { missing: 'Escribe el monto de la rebaja.', over: 'La rebaja supera el capital que debes' },
};

export function adjustmentErrors(draft: AdjustmentDraft, kind: AdjustmentKind, outstanding: number, today: string): AdjustmentErrors {
  const words = WORDS[kind];
  const amount = parseAmount(draft.amount);
  const day = parseDay(draft.paymentDate);
  return {
    amount:
      amount === null || amount <= 0
        ? words.missing
        : cents(amount) > cents(outstanding)
          ? `${words.over}: ${loanMoney.format(outstanding)}`
          : null,
    paymentDate: !draft.paymentDate.trim()
      ? 'Escoge la fecha.'
      : !day
        ? 'Escribe la fecha como DD/MM/AAAA'
        : day > today
          ? 'La fecha no puede ser futura.'
          : null,
    paymentMethodId: kind === 'prepayment' && !draft.paymentMethodId ? 'Escoge el medio de pago.' : null,
    reason: kind === 'discount' && !draft.reason.trim() ? 'Escribe el motivo de la rebaja.' : null,
  };
}

export function adjustmentRequest(draft: AdjustmentDraft, kind: 'prepayment', plan: LoanPlanRequest | null): RecordLoanPrepaymentRequest;
export function adjustmentRequest(draft: AdjustmentDraft, kind: 'discount', plan: LoanPlanRequest | null): RecordLoanDiscountRequest;
export function adjustmentRequest(
  draft: AdjustmentDraft,
  kind: AdjustmentKind,
  plan: LoanPlanRequest | null,
): RecordLoanPrepaymentRequest | RecordLoanDiscountRequest {
  const amount = parseAmount(draft.amount) ?? 0;
  const day = parseDay(draft.paymentDate) ?? '';
  const withPlan = plan ? { plan } : {};
  if (kind === 'discount') return { amount, discountDate: day, reason: draft.reason.trim(), ...withPlan };
  const notes = draft.notes.trim();
  return { amount, paymentDate: day, paymentMethodId: draft.paymentMethodId, ...(notes ? { notes } : {}), ...withPlan };
}
