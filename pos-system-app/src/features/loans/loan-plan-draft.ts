import type { LoanDetail, LoanPlanRequest } from '@pos/dto-types';

import { shortDay, typedAmount, typedDay } from '../expenses/format';
import { parseAmount } from '../shift/format';
import { parseDay } from '../shift/parse-day';
import { loanMoney } from './loan-draft';
import {
  BELOW_PRINCIPAL_MESSAGE,
  FIRST_DATE_BEFORE_LOAN_MESSAGE,
  FIRST_DATE_MESSAGE,
  INSTALLMENT_AMOUNT_MESSAGE,
  INSTALLMENT_DECIMALS_MESSAGE,
  INSTALLMENTS_MESSAGE,
  INTEREST_AMOUNT_MESSAGE,
  INTEREST_DECIMALS_MESSAGE,
  installmentDueDate,
  interestOnlyPlan,
  LAST_DATE_BEFORE_FIRST_MESSAGE,
  LAST_DATE_MESSAGE,
  loanPlanProblem,
  MAX_MONTHLY_RATE,
  MONTHLY_RATE_MESSAGE,
  PLAN_TOO_LARGE_MESSAGE,
  planFigures,
  planTotal,
  suggestedInstallment,
  suggestedInterest,
  TOTAL_MISMATCH_MESSAGE,
  type LoanPlan,
  type LoanPlanFigures,
  type LoanPlanFrequency,
  type LoanPlanKind,
} from './loan-plan';

export type { LoanPlanFrequency, LoanPlanKind };

export const PLAN_FREQUENCIES: { value: LoanPlanFrequency; label: string }[] = [
  { value: 'DAILY', label: 'Diaria' },
  { value: 'WEEKLY', label: 'Semanal' },
  { value: 'BIWEEKLY', label: 'Quincenal' },
  { value: 'MONTHLY', label: 'Mensual' },
];

export const FREQUENCY_HINTS: Record<LoanPlanFrequency, string> = {
  DAILY: 'Diaria cuenta todos los días, también domingos y festivos.',
  WEEKLY: 'Cada 7 días desde la primera fecha.',
  BIWEEKLY: 'Cada 15 días desde la primera fecha.',
  MONTHLY: 'El mismo día de cada mes; si el mes es más corto, el último día.',
};

export interface PlanDraft {
  enabled: boolean;
  kind: LoanPlanKind;
  frequency: LoanPlanFrequency;
  installments: string;
  monthlyRate: string;
  installmentAmount: string;
  firstDate: string;
  finalDate: string;
  amountTouched: boolean;
}

export type PlanErrors = Record<'installments' | 'installmentAmount' | 'firstDate' | 'finalDate' | 'monthlyRate', string | null>;

export const NO_PLAN_ERRORS: PlanErrors = {
  installments: null,
  installmentAmount: null,
  firstDate: null,
  finalDate: null,
  monthlyRate: null,
};

const cents = (value: number) => Math.round(value * 100);
const isInterestOnly = (draft: Pick<PlanDraft, 'kind'>) => draft.kind === 'INTEREST_ONLY';

export function parseRate(text: string): number | null {
  const plain = text.replace(/[%\s]/g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(plain)) return null;
  const value = Number(plain);
  return value > 0 && value <= MAX_MONTHLY_RATE ? value : null;
}

export function parseCount(text: string): number | null {
  const plain = text.trim();
  return /^\d{1,4}$/.test(plain) ? Number(plain) : null;
}

const firstDateAfter = (loanDate: string | null, frequency: LoanPlanFrequency) =>
  loanDate ? typedDay(installmentDueDate({ frequency, firstDate: loanDate }, 1)) : '';

export const emptyPlanDraft = (loanDate: string | null, enabled = false): PlanDraft => ({
  enabled,
  kind: 'EQUAL',
  frequency: 'MONTHLY',
  installments: '',
  monthlyRate: '',
  installmentAmount: '',
  firstDate: firstDateAfter(loanDate, 'MONTHLY'),
  finalDate: '',
  amountTouched: false,
});

export function planDraftOf(plan: NonNullable<LoanDetail['plan']>): PlanDraft {
  return {
    enabled: true,
    kind: plan.kind ?? 'EQUAL',
    frequency: plan.frequency,
    installments: String(plan.installments),
    monthlyRate: plan.monthlyRate === null ? '' : typedAmount.format(plan.monthlyRate),
    installmentAmount: typedAmount.format(plan.installmentAmount),
    firstDate: typedDay(plan.firstDate),
    finalDate: plan.finalDate ? typedDay(plan.finalDate) : '',
    amountTouched: true,
  };
}

function rateSuggestion(draft: PlanDraft, principal: number | null): number | null {
  const rate = parseRate(draft.monthlyRate);
  if (rate === null || principal === null || principal <= 0) return null;
  if (isInterestOnly(draft)) return suggestedInterest({ principal, monthlyRate: rate, frequency: draft.frequency });
  const installments = parseCount(draft.installments);
  if (installments === null || installments < 1) return null;
  return suggestedInstallment({ principal, monthlyRate: rate, frequency: draft.frequency, installments });
}

export function withSuggestion(draft: PlanDraft, principal: number | null): PlanDraft {
  if (draft.amountTouched) return draft;
  const suggestion = rateSuggestion(draft, principal);
  return suggestion === null ? draft : { ...draft, installmentAmount: typedAmount.format(suggestion) };
}

export const withKind = (draft: PlanDraft, kind: LoanPlanKind, principal: number | null): PlanDraft =>
  draft.kind === kind
    ? draft
    : withSuggestion({ ...draft, kind, installmentAmount: '', amountTouched: false }, principal);

export function withFrequency(
  draft: PlanDraft,
  frequency: LoanPlanFrequency,
  loanDate: string | null,
  principal: number | null,
): PlanDraft {
  const untouchedDate = !draft.firstDate.trim() || draft.firstDate === firstDateAfter(loanDate, draft.frequency);
  return withSuggestion(
    { ...draft, frequency, firstDate: untouchedDate ? firstDateAfter(loanDate, frequency) : draft.firstDate },
    principal,
  );
}

export function withLoanDate(draft: PlanDraft, previous: string | null, loanDate: string | null): PlanDraft {
  const untouchedDate = !draft.firstDate.trim() || draft.firstDate === firstDateAfter(previous, draft.frequency);
  return untouchedDate ? { ...draft, firstDate: firstDateAfter(loanDate, draft.frequency) } : draft;
}

export const withRate = (draft: PlanDraft, monthlyRate: string, principal: number | null): PlanDraft =>
  withSuggestion({ ...draft, monthlyRate }, principal);

export const withCount = (draft: PlanDraft, installments: string, principal: number | null): PlanDraft =>
  withSuggestion({ ...draft, installments }, principal);

export const typedInstallment = (draft: PlanDraft, amount: string): PlanDraft => ({
  ...draft,
  installmentAmount: amount,
  amountTouched: true,
});

export function withRateInstallment(draft: PlanDraft, principal: number | null): PlanDraft {
  const suggestion = rateSuggestion(draft, principal);
  return suggestion === null ? draft : { ...draft, installmentAmount: typedAmount.format(suggestion), amountTouched: false };
}

export function differsFromRate(draft: PlanDraft, principal: number | null): boolean {
  const suggestion = rateSuggestion(draft, principal);
  const amount = parseAmount(draft.installmentAmount);
  return suggestion !== null && draft.amountTouched && amount !== null && cents(amount) !== cents(suggestion);
}

const DAYS_TEXT: Record<LoanPlanFrequency, string> = {
  DAILY: '1 día',
  WEEKLY: '7 días',
  BIWEEKLY: '15 días',
  MONTHLY: '30 días',
};

export function rateHint(draft: PlanDraft, principal: number | null): string | null {
  const suggestion = rateSuggestion(draft, principal);
  const rate = parseRate(draft.monthlyRate);
  if (suggestion === null || rate === null || principal === null) return null;
  if (differsFromRate(draft, principal)) return `La escribiste a mano. Con la tasa sería ${loanMoney.format(suggestion)}.`;
  return `Calculada con la tasa: ${loanMoney.format(principal)} × ${rate.toLocaleString('es-CO')} % × ${DAYS_TEXT[draft.frequency]} / 30${
    isInterestOnly(draft) ? '' : ' + capital'
  }. Puedes cambiarla.`;
}

function planOf(draft: PlanDraft, principal: number): LoanPlan | null {
  const amount = parseAmount(draft.installmentAmount);
  const first = parseDay(draft.firstDate);
  const monthlyRate = draft.monthlyRate.trim() ? parseRate(draft.monthlyRate) : null;
  if (amount === null || first === null) return null;
  if (isInterestOnly(draft)) {
    const last = parseDay(draft.finalDate);
    if (last === null) return null;
    return interestOnlyPlan({ frequency: draft.frequency, installmentAmount: amount, firstDate: first, finalDate: last, monthlyRate }, principal);
  }
  const installments = parseCount(draft.installments);
  if (installments === null) return null;
  return {
    kind: 'EQUAL',
    frequency: draft.frequency,
    installments,
    installmentAmount: amount,
    total: planTotal({ principal, frequency: draft.frequency, installments, installmentAmount: amount, monthlyRate }),
    firstDate: first,
    monthlyRate,
  };
}

export function planPreview(draft: PlanDraft, principal: number | null): LoanPlanFigures | null {
  if (!draft.enabled || principal === null || principal <= 0) return null;
  const plan = planOf(draft, principal);
  if (!plan || plan.installments < 1 || plan.installmentAmount <= 0) return null;
  return planFigures(plan, principal);
}

export function planSummary(draft: PlanDraft, principal: number | null, today: string): string | null {
  const preview = planPreview(draft, principal);
  const plan = principal === null ? null : planOf(draft, principal);
  const first = parseDay(draft.firstDate);
  if (!preview || !plan || !first) return null;
  const when = (day: string) => stamp(day, today);
  if (isInterestOnly(draft)) {
    return `${loanMoney.format(preview.interest)} de intereses en ${plan.installments} ${plan.installments === 1 ? 'cuota' : 'cuotas'} de ${loanMoney.format(plan.installmentAmount)}. La del ${when(preview.lastDate)} trae también el capital: ${loanMoney.format(preview.lastInstallment)}.`;
  }
  const last =
    cents(preview.lastInstallment) === cents(plan.installmentAmount) ? '' : ` La última, ${loanMoney.format(preview.lastInstallment)}.`;
  return `${loanMoney.format(preview.interest)} de intereses · ${plan.installments} cuotas de ${loanMoney.format(plan.installmentAmount)}, hasta el ${when(preview.lastDate)}. Por cuota: ${loanMoney.format(preview.installmentCapital)} de capital y ${loanMoney.format(preview.installmentInterest)} de intereses.${last}`;
}

export function stamp(day: string, today: string): string {
  const full = shortDay(day);
  return day.slice(0, 4) === today.slice(0, 4) ? full.slice(0, -5) : full;
}

const FIELD_OF: Record<string, keyof PlanErrors> = {
  [INSTALLMENTS_MESSAGE]: 'installments',
  [BELOW_PRINCIPAL_MESSAGE]: 'installments',
  [TOTAL_MISMATCH_MESSAGE]: 'installmentAmount',
  [INSTALLMENT_AMOUNT_MESSAGE]: 'installmentAmount',
  [INSTALLMENT_DECIMALS_MESSAGE]: 'installmentAmount',
  [FIRST_DATE_MESSAGE]: 'firstDate',
  [FIRST_DATE_BEFORE_LOAN_MESSAGE]: 'firstDate',
  [MONTHLY_RATE_MESSAGE]: 'monthlyRate',
  [PLAN_TOO_LARGE_MESSAGE]: 'installmentAmount',
  [INTEREST_AMOUNT_MESSAGE]: 'installmentAmount',
  [INTEREST_DECIMALS_MESSAGE]: 'installmentAmount',
  [LAST_DATE_MESSAGE]: 'finalDate',
  [LAST_DATE_BEFORE_FIRST_MESSAGE]: 'finalDate',
};

export function checkPlan(
  draft: PlanDraft,
  principal: number | null,
  loanDate: string | null,
): { errors: PlanErrors; request: LoanPlanRequest | null } {
  const errors: PlanErrors = { ...NO_PLAN_ERRORS };
  if (!draft.enabled) return { errors, request: null };
  const interestOnly = isInterestOnly(draft);
  const first = parseDay(draft.firstDate);
  const last = parseDay(draft.finalDate);
  const amount = parseAmount(draft.installmentAmount);
  const installments = parseCount(draft.installments);
  const rate = draft.monthlyRate.trim() ? parseRate(draft.monthlyRate) : null;

  if (!interestOnly) {
    if (!draft.installments.trim()) errors.installments = 'Escribe el número de cuotas.';
    else if (installments === null || installments < 1) errors.installments = `${INSTALLMENTS_MESSAGE}.`;
  }
  if (!draft.installmentAmount.trim()) {
    errors.installmentAmount = interestOnly ? 'Escribe los intereses por cuota.' : 'Escribe el valor de la cuota.';
  } else if (amount === null || amount <= 0) {
    errors.installmentAmount = `${interestOnly ? INTEREST_AMOUNT_MESSAGE : INSTALLMENT_AMOUNT_MESSAGE}.`;
  }
  if (!draft.firstDate.trim()) errors.firstDate = 'Escoge la primera fecha.';
  else if (first === null) errors.firstDate = 'Escribe la fecha como DD/MM/AAAA';
  if (interestOnly) {
    if (!draft.finalDate.trim()) errors.finalDate = 'Escoge la fecha final.';
    else if (last === null) errors.finalDate = 'Escribe la fecha como DD/MM/AAAA';
  }
  if (draft.monthlyRate.trim() && rate === null) errors.monthlyRate = `${MONTHLY_RATE_MESSAGE}.`;
  if (Object.values(errors).some(Boolean) || principal === null || principal <= 0 || !loanDate) {
    return { errors, request: null };
  }

  const plan = planOf(draft, principal);
  if (!plan) return { errors, request: null };
  const problem = loanPlanProblem(plan, principal, loanDate);
  if (problem) {
    const field = interestOnly && problem === INSTALLMENTS_MESSAGE ? 'finalDate' : (FIELD_OF[problem] ?? 'installments');
    errors[field] = `${problem}.`;
    return { errors, request: null };
  }
  const common = { frequency: draft.frequency, installmentAmount: plan.installmentAmount, firstDate: plan.firstDate, monthlyRate: rate };
  return {
    errors,
    request: interestOnly
      ? { kind: 'INTEREST_ONLY', ...common, finalDate: plan.finalDate ?? plan.firstDate }
      : { ...common, installments: plan.installments },
  };
}
