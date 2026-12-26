import type { LoanPlanRequest } from '@pos/dto-types';
import {
  BELOW_PRINCIPAL_MESSAGE,
  FIRST_DATE_BEFORE_LOAN_MESSAGE,
  FIRST_DATE_MESSAGE,
  INSTALLMENT_AMOUNT_MESSAGE,
  INSTALLMENT_DECIMALS_MESSAGE,
  INSTALLMENTS_MESSAGE,
  MONTHLY_RATE_MESSAGE,
  TOTAL_MISMATCH_MESSAGE,
  defaultPlanTotal,
  loanPlanProblem,
  planFigures,
  proposeLoanPayment,
  suggestedInstallment,
  type LoanPaymentProposal,
  type LoanPlan,
  type LoanPlanFigures,
  type LoanPlanFrequency,
} from '@pos/core/loan-plan';
import { installmentDueDate } from '@pos/core/payment-plan';
import { formatLoanMoney, shortDay } from './loan-format';

export type { LoanPlanFrequency };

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
  frequency: LoanPlanFrequency;
  installments: number;
  monthlyRate: number;
  installmentAmount: number;
  firstDate: string;
  amountTouched: boolean;
}

export type PlanDraftErrors = Record<'installments' | 'installmentAmount' | 'firstDate' | 'monthlyRate', string | null>;

const filled = (value: number) => !Number.isNaN(value);
const firstDateAfter = (loanDate: string, frequency: LoanPlanFrequency) =>
  loanDate ? installmentDueDate({ frequency, firstDate: loanDate }, 1) : '';

export const emptyPlanDraft = (loanDate: string): PlanDraft => ({
  enabled: false,
  frequency: 'MONTHLY',
  installments: NaN,
  monthlyRate: NaN,
  installmentAmount: NaN,
  firstDate: firstDateAfter(loanDate, 'MONTHLY'),
  amountTouched: false,
});

export const planDraftOf = (plan: LoanPlan): PlanDraft => ({
  enabled: true,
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

export function withSuggestedInstallment(draft: PlanDraft, principal: number): PlanDraft {
  if (draft.amountTouched || !filled(draft.monthlyRate) || !filled(principal) || principal <= 0) return draft;
  if (!Number.isInteger(draft.installments) || draft.installments < 1) return draft;
  const installmentAmount = suggestedInstallment({
    principal,
    monthlyRate: draft.monthlyRate,
    frequency: draft.frequency,
    installments: draft.installments,
  });
  return { ...draft, installmentAmount };
}

const planOf = (draft: PlanDraft): LoanPlan => ({
  frequency: draft.frequency,
  installments: draft.installments,
  installmentAmount: draft.installmentAmount,
  total: defaultPlanTotal(draft.installments, draft.installmentAmount),
  firstDate: draft.firstDate,
  monthlyRate: filled(draft.monthlyRate) ? draft.monthlyRate : null,
});

const complete = (draft: PlanDraft) =>
  Number.isInteger(draft.installments) &&
  draft.installments >= 1 &&
  filled(draft.installmentAmount) &&
  draft.installmentAmount > 0 &&
  !!draft.firstDate;

export function planPreview(draft: PlanDraft, principal: number): LoanPlanFigures | null {
  if (!draft.enabled || !complete(draft) || !filled(principal) || principal <= 0) return null;
  return planFigures(planOf(draft), principal);
}

export function planSummaryText(draft: PlanDraft, principal: number): string | null {
  const preview = planPreview(draft, principal);
  if (!preview) return null;
  return `${formatLoanMoney(preview.interest)} de intereses · ${draft.installments} cuotas de ${formatLoanMoney(draft.installmentAmount)}, del ${shortDay(draft.firstDate, true)} al ${shortDay(preview.lastDate, true)}. Cada una: ${formatLoanMoney(preview.installmentCapital)} de capital y ${formatLoanMoney(preview.installmentInterest)} de intereses.`;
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
};

export function planDraftErrors(draft: PlanDraft, principal: number, loanDate: string): PlanDraftErrors {
  const errors: PlanDraftErrors = { installments: null, installmentAmount: null, firstDate: null, monthlyRate: null };
  if (!draft.enabled) return errors;
  if (!filled(draft.installments)) errors.installments = 'Escribe el número de cuotas.';
  if (!filled(draft.installmentAmount)) errors.installmentAmount = 'Escribe el valor de la cuota.';
  if (!draft.firstDate) errors.firstDate = 'Escoge la primera fecha.';
  if (Object.values(errors).some((error) => error !== null)) return errors;
  const problem = loanPlanProblem(planOf(draft), filled(principal) && principal > 0 ? principal : 0, loanDate);
  if (problem) errors[FIELD_OF[problem] ?? 'installments'] = `${problem}.`;
  return errors;
}

export function planRequest(draft: PlanDraft): LoanPlanRequest | null {
  if (!draft.enabled) return null;
  return {
    frequency: draft.frequency,
    installments: draft.installments,
    installmentAmount: draft.installmentAmount,
    firstDate: draft.firstDate,
    monthlyRate: filled(draft.monthlyRate) ? draft.monthlyRate : null,
  };
}

export function rateHint(draft: PlanDraft, principal: number): string | null {
  if (!filled(draft.monthlyRate) || !filled(principal) || principal <= 0) return null;
  return `Calculada: ${formatLoanMoney(principal)} × ${draft.monthlyRate.toLocaleString('es-CO')} % × ${
    { DAILY: '1 día', WEEKLY: '7 días', BIWEEKLY: '15 días', MONTHLY: '30 días' }[draft.frequency]
  } / 30 + capital. Puedes cambiarla.`;
}

export interface PlanLike {
  frequency: LoanPlanFrequency;
  installments: number;
  installmentAmount: number;
  total: number;
  firstDate: string;
  monthlyRate: number | null;
  lastDate?: string;
}

export const planDescription = (plan: PlanLike & { lastDate: string }): string =>
  `${plan.installments} cuotas ${PLURAL[plan.frequency]} de ${formatLoanMoney(plan.installmentAmount)}${
    plan.frequency === 'DAILY' ? ', todos los días del calendario' : ''
  }, del ${shortDay(plan.firstDate, true)} al ${shortDay(plan.lastDate, true)}.`;

export const planHeadline = (principal: number, plan: PlanLike): string =>
  [
    plan.monthlyRate === null
      ? formatLoanMoney(principal)
      : `${formatLoanMoney(principal)} al ${plan.monthlyRate.toLocaleString('es-CO')} % mensual`,
    `cuota ${SINGULAR[plan.frequency]} de ${formatLoanMoney(plan.installmentAmount)}`,
  ].join(' · ');

export function installmentProposal(
  loan: { principal: number; outstanding: number; plan: PlanLike & { paid: number } },
  amount: number,
  today: string,
): LoanPaymentProposal {
  const { paid, ...plan } = loan.plan;
  return proposeLoanPayment(
    {
      frequency: plan.frequency,
      installments: plan.installments,
      installmentAmount: plan.installmentAmount,
      total: plan.total,
      firstDate: plan.firstDate,
      monthlyRate: plan.monthlyRate,
    },
    loan.principal,
    { paid, outstanding: loan.outstanding },
    amount,
    today,
  );
}
