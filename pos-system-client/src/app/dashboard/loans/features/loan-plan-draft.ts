import type { LoanPlanRequest } from '@pos/dto-types';
import type { NumericFormatProps } from 'react-number-format';
import {
  BELOW_PRINCIPAL_MESSAGE,
  FIRST_DATE_BEFORE_LOAN_MESSAGE,
  FIRST_DATE_MESSAGE,
  INSTALLMENT_AMOUNT_MESSAGE,
  INSTALLMENT_DECIMALS_MESSAGE,
  INSTALLMENTS_MESSAGE,
  INTEREST_AMOUNT_MESSAGE,
  INTEREST_DECIMALS_MESSAGE,
  LAST_DATE_BEFORE_FIRST_MESSAGE,
  LAST_DATE_MESSAGE,
  MAX_MONTHLY_RATE,
  MONTHLY_RATE_MESSAGE,
  PLAN_TOO_LARGE_MESSAGE,
  TOTAL_MISMATCH_MESSAGE,
  interestOnlyPlan,
  loanPlanProblem,
  nextInstallmentAmount,
  planFigures,
  planTotal,
  proposeLoanPayment,
  suggestedInstallment,
  suggestedInterest,
  type LoanPaymentProposal,
  type LoanPlan,
  type LoanPlanFigures,
  type LoanPlanFrequency,
  type LoanPlanKind,
} from '@pos/core/loan-plan';
import { installmentDueDate } from '@pos/core/payment-plan';
import { formatLoanMoney, shortDay } from './loan-format';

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

const PLURAL: Record<LoanPlanFrequency, string> = {
  DAILY: 'diarias',
  WEEKLY: 'semanales',
  BIWEEKLY: 'quincenales',
  MONTHLY: 'mensuales',
};

const SINGULAR: Record<LoanPlanFrequency, string> = {
  DAILY: 'diaria',
  WEEKLY: 'semanal',
  BIWEEKLY: 'quincenal',
  MONTHLY: 'mensual',
};

export interface PlanDraft {
  enabled: boolean;
  kind: LoanPlanKind;
  finalDate: string;
  frequency: LoanPlanFrequency;
  installments: number;
  monthlyRate: number;
  installmentAmount: number;
  firstDate: string;
  amountTouched: boolean;
}

export type PlanDraftErrors = Record<
  'installments' | 'installmentAmount' | 'firstDate' | 'finalDate' | 'monthlyRate',
  string | null
>;

export const NO_PLAN_ERRORS: PlanDraftErrors = {
  installments: null,
  installmentAmount: null,
  firstDate: null,
  finalDate: null,
  monthlyRate: null,
};

const isInterestOnly = (draft: Pick<PlanDraft, 'kind'>) => draft.kind === 'INTEREST_ONLY';

const filled = (value: number) => !Number.isNaN(value);
const cents = (value: number) => Math.round(value * 100);
const firstDateAfter = (loanDate: string, frequency: LoanPlanFrequency) =>
  loanDate ? installmentDueDate({ frequency, firstDate: loanDate }, 1) : '';

export const emptyPlanDraft = (loanDate: string): PlanDraft => ({
  enabled: false,
  kind: 'EQUAL',
  finalDate: '',
  frequency: 'MONTHLY',
  installments: NaN,
  monthlyRate: NaN,
  installmentAmount: NaN,
  firstDate: firstDateAfter(loanDate, 'MONTHLY'),
  amountTouched: false,
});

export const planDraftOf = (plan: LoanPlan): PlanDraft => ({
  enabled: true,
  kind: plan.kind ?? 'EQUAL',
  finalDate: plan.finalDate ?? '',
  frequency: plan.frequency,
  installments: plan.installments,
  monthlyRate: plan.monthlyRate ?? NaN,
  installmentAmount: plan.installmentAmount,
  firstDate: plan.firstDate,
  amountTouched: true,
});

export function withFrequency(draft: PlanDraft, frequency: LoanPlanFrequency, loanDate: string): PlanDraft {
  const untouchedDate = !draft.firstDate || draft.firstDate === firstDateAfter(loanDate, draft.frequency);
  return { ...draft, frequency, firstDate: untouchedDate ? firstDateAfter(loanDate, frequency) : draft.firstDate };
}

export function withLoanDate(draft: PlanDraft, previousLoanDate: string, loanDate: string): PlanDraft {
  const untouchedDate = !draft.firstDate || draft.firstDate === firstDateAfter(previousLoanDate, draft.frequency);
  return untouchedDate ? { ...draft, firstDate: firstDateAfter(loanDate, draft.frequency) } : draft;
}

export const RATE_INPUT_PROPS = {
  suffix: ' %',
  decimalSeparator: ',',
  allowedDecimalSeparators: [',', '.'],
  decimalScale: 2,
  allowNegative: false,
  inputMode: 'decimal',
  isAllowed: ({ floatValue }) => floatValue === undefined || floatValue <= MAX_MONTHLY_RATE,
} satisfies NumericFormatProps;

function rateSuggestion(draft: PlanDraft, principal: number): number | null {
  if (!filled(draft.monthlyRate) || !filled(principal) || principal <= 0) return null;
  if (isInterestOnly(draft)) {
    return suggestedInterest({ principal, monthlyRate: draft.monthlyRate, frequency: draft.frequency });
  }
  if (!Number.isInteger(draft.installments) || draft.installments < 1) return null;
  return suggestedInstallment({
    principal,
    monthlyRate: draft.monthlyRate,
    frequency: draft.frequency,
    installments: draft.installments,
  });
}

export function withSuggestedInstallment(draft: PlanDraft, principal: number): PlanDraft {
  const installmentAmount = draft.amountTouched ? null : rateSuggestion(draft, principal);
  return installmentAmount === null ? draft : { ...draft, installmentAmount };
}

export const withKind = (draft: PlanDraft, kind: LoanPlanKind, principal: number): PlanDraft =>
  draft.kind === kind
    ? draft
    : withSuggestedInstallment({ ...draft, kind, installmentAmount: NaN, amountTouched: false }, principal);

export const withMonthlyRate = (draft: PlanDraft, monthlyRate: number, principal: number): PlanDraft =>
  withSuggestedInstallment({ ...draft, monthlyRate }, principal);

export function withRateInstallment(draft: PlanDraft, principal: number): PlanDraft {
  const installmentAmount = rateSuggestion(draft, principal);
  return installmentAmount === null ? draft : { ...draft, installmentAmount, amountTouched: false };
}

const planOf = (draft: PlanDraft, principal: number): LoanPlan => {
  const monthlyRate = filled(draft.monthlyRate) ? draft.monthlyRate : null;
  if (isInterestOnly(draft)) {
    return interestOnlyPlan(
      {
        frequency: draft.frequency,
        installmentAmount: draft.installmentAmount,
        firstDate: draft.firstDate,
        finalDate: draft.finalDate,
        monthlyRate,
      },
      filled(principal) && principal > 0 ? principal : 0,
    );
  }
  return {
    frequency: draft.frequency,
    installments: draft.installments,
    installmentAmount: draft.installmentAmount,
    total: planTotal({
      principal: filled(principal) && principal > 0 ? principal : 0,
      frequency: draft.frequency,
      installments: draft.installments,
      installmentAmount: draft.installmentAmount,
      monthlyRate,
    }),
    firstDate: draft.firstDate,
    monthlyRate,
  };
};

const complete = (draft: PlanDraft) =>
  isInterestOnly(draft)
    ? filled(draft.installmentAmount) && draft.installmentAmount > 0 && !!draft.firstDate && !!draft.finalDate
    : Number.isInteger(draft.installments) &&
  draft.installments >= 1 &&
  filled(draft.installmentAmount) &&
  draft.installmentAmount > 0 &&
  !!draft.firstDate;

export function planPreview(draft: PlanDraft, principal: number): LoanPlanFigures | null {
  if (!draft.enabled || !complete(draft) || !filled(principal) || principal <= 0) return null;
  const plan = planOf(draft, principal);
  if (isInterestOnly(draft) && plan.installments < 1) return null;
  return planFigures(plan, principal);
}

export function liveFinalDateError(draft: PlanDraft, errors: PlanDraftErrors): string | null {
  return draft.enabled && isInterestOnly(draft) && draft.finalDate ? errors.finalDate : null;
}

export function planSummaryText(draft: PlanDraft, principal: number): string | null {
  const preview = planPreview(draft, principal);
  if (!preview) return null;
  if (isInterestOnly(draft)) {
    const count = planOf(draft, principal).installments;
    return `${formatLoanMoney(preview.interest)} de intereses en ${count} ${count === 1 ? 'cuota' : 'cuotas'} de ${formatLoanMoney(draft.installmentAmount)}. La última, el ${shortDay(preview.lastDate, true)}, es de ${formatLoanMoney(preview.lastInstallment)} con el capital.`;
  }
  return `${formatLoanMoney(preview.interest)} de intereses · ${draft.installments} cuotas de ${formatLoanMoney(draft.installmentAmount)}, del ${shortDay(draft.firstDate, true)} al ${shortDay(preview.lastDate, true)}. Cada una: ${formatLoanMoney(preview.installmentCapital)} de capital y ${formatLoanMoney(preview.installmentInterest)} de intereses.${
    Math.round(preview.lastInstallment * 100) === Math.round(draft.installmentAmount * 100)
      ? ''
      : ` La última, ${formatLoanMoney(preview.lastInstallment)}.`
  }`;
}

const FIELD_OF: Record<string, keyof PlanDraftErrors> = {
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

export function planDraftErrors(draft: PlanDraft, principal: number, loanDate: string): PlanDraftErrors {
  const errors: PlanDraftErrors = { ...NO_PLAN_ERRORS };
  if (!draft.enabled) return errors;
  const interestOnly = isInterestOnly(draft);
  if (!interestOnly && !filled(draft.installments)) errors.installments = 'Escribe el número de cuotas.';
  if (!filled(draft.installmentAmount)) {
    errors.installmentAmount = interestOnly ? 'Escribe los intereses por cuota.' : 'Escribe el valor de la cuota.';
  }
  if (!draft.firstDate) errors.firstDate = 'Escoge la primera fecha.';
  if (interestOnly && !draft.finalDate) errors.finalDate = 'Escoge la fecha final.';
  if (Object.values(errors).some((error) => error !== null)) return errors;
  const problem = loanPlanProblem(planOf(draft, principal), filled(principal) && principal > 0 ? principal : 0, loanDate);
  if (problem) {
    const field = interestOnly && problem === INSTALLMENTS_MESSAGE ? 'finalDate' : (FIELD_OF[problem] ?? 'installments');
    errors[field] = `${problem}.`;
  }
  return errors;
}

export function planRequest(draft: PlanDraft): LoanPlanRequest | null {
  if (!draft.enabled) return null;
  if (isInterestOnly(draft)) {
    return {
      kind: 'INTEREST_ONLY',
      frequency: draft.frequency,
      installmentAmount: draft.installmentAmount,
      firstDate: draft.firstDate,
      finalDate: draft.finalDate,
      monthlyRate: filled(draft.monthlyRate) ? draft.monthlyRate : null,
    };
  }
  return {
    frequency: draft.frequency,
    installments: draft.installments,
    installmentAmount: draft.installmentAmount,
    firstDate: draft.firstDate,
    monthlyRate: filled(draft.monthlyRate) ? draft.monthlyRate : null,
  };
}

export function differsFromRate(draft: PlanDraft, principal: number): boolean {
  const suggestion = rateSuggestion(draft, principal);
  return suggestion !== null && draft.amountTouched && cents(draft.installmentAmount) !== cents(suggestion);
}

export function rateHint(draft: PlanDraft, principal: number): string | null {
  const suggestion = rateSuggestion(draft, principal);
  if (suggestion === null) return null;
  if (differsFromRate(draft, principal)) return `La escribiste a mano. Con la tasa sería ${formatLoanMoney(suggestion)}.`;
  return `Calculada: ${formatLoanMoney(principal)} × ${draft.monthlyRate.toLocaleString('es-CO')} % × ${
    { DAILY: '1 día', WEEKLY: '7 días', BIWEEKLY: '15 días', MONTHLY: '30 días' }[draft.frequency]
  } / 30${isInterestOnly(draft) ? '' : ' + capital'}. Puedes cambiarla.`;
}

export interface PlanLike {
  kind?: LoanPlanKind | undefined;
  finalDate?: string | null | undefined;
  frequency: LoanPlanFrequency;
  installments: number;
  installmentAmount: number;
  total: number;
  firstDate: string;
  monthlyRate: number | null;
  lastDate?: string;
}

const INTEREST_CYCLE: Record<LoanPlanFrequency, (firstDate: string) => string> = {
  DAILY: () => 'todos los días',
  WEEKLY: () => 'cada semana',
  BIWEEKLY: () => 'cada 15 días',
  MONTHLY: (firstDate) => `el ${Number(firstDate.slice(8, 10))} de cada mes`,
};

export const planDescription = (plan: PlanLike & { lastDate: string }): string =>
  plan.kind === 'INTEREST_ONLY'
    ? `Intereses ${INTEREST_CYCLE[plan.frequency](plan.firstDate)}. El capital completo se paga el ${shortDay(plan.lastDate, true)}, con la última.`
    : `${plan.installments} cuotas ${PLURAL[plan.frequency]} de ${formatLoanMoney(plan.installmentAmount)}${
    plan.frequency === 'DAILY' ? ', todos los días del calendario' : ''
  }, del ${shortDay(plan.firstDate, true)} al ${shortDay(plan.lastDate, true)}.`;

const EACH: Record<LoanPlanFrequency, string> = {
  DAILY: 'cada día',
  WEEKLY: 'cada semana',
  BIWEEKLY: 'cada 15 días',
  MONTHLY: 'cada mes',
};

export const planHeadline = (principal: number, plan: PlanLike): string =>
  plan.kind === 'INTEREST_ONLY'
    ? ['Solo intereses', formatLoanMoney(principal), `${formatLoanMoney(plan.installmentAmount)} ${EACH[plan.frequency]}`].join(' · ')
    : [
        plan.monthlyRate === null
          ? formatLoanMoney(principal)
          : `${formatLoanMoney(principal)} al ${plan.monthlyRate.toLocaleString('es-CO')} % mensual`,
        `cuota ${SINGULAR[plan.frequency]} de ${formatLoanMoney(plan.installmentAmount)}`,
      ].join(' · ');

export const loanHeadline = (loan: { principal: number; plan: PlanLike & { capital?: number | undefined } }): string =>
  planHeadline(loan.plan.capital ?? loan.principal, loan.plan);

const corePlan = (plan: PlanLike): LoanPlan => ({
  kind: plan.kind ?? 'EQUAL',
  finalDate: plan.finalDate ?? null,
  frequency: plan.frequency,
  installments: plan.installments,
  installmentAmount: plan.installmentAmount,
  total: plan.total,
  firstDate: plan.firstDate,
  monthlyRate: plan.monthlyRate,
});

interface PlannedLoan {
  principal: number;
  outstanding: number;
  interestPaid?: number | undefined;
  plan: PlanLike & { paid: number; capital?: number | undefined; interestPaid?: number | undefined };
}

const standingOf = (loan: PlannedLoan) => ({
  paid: loan.plan.paid,
  interestPaid: loan.plan.interestPaid ?? loan.interestPaid,
  outstanding: loan.outstanding,
});

export const nextInstallmentProposal = (loan: PlannedLoan, today: string): number | null =>
  nextInstallmentAmount(corePlan(loan.plan), loan.plan.capital ?? loan.principal, standingOf(loan), today);

export function installmentProposal(loan: PlannedLoan, amount: number, today: string): LoanPaymentProposal {
  return proposeLoanPayment(corePlan(loan.plan), loan.plan.capital ?? loan.principal, standingOf(loan), amount, today);
}
