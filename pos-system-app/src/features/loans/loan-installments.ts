import type { LoanDetail } from '@pos/dto-types';

import { loanMoney } from './loan-draft';
import {
  nextInstallmentAmount,
  proposeLoanPayment,
  type LoanPaymentProposal,
  type LoanPlan,
  type LoanPlanFrequency,
} from './loan-plan';
import { stamp } from './loan-plan-draft';

export type Plan = NonNullable<LoanDetail['plan']>;
export type Installment = LoanDetail['installments'][number];

const VISIBLE = 5;
const DAY_MS = 24 * 60 * 60 * 1000;
const cents = (value: number) => Math.round(value * 100);

export function visibleInstallments<T extends { status: string }>(installments: readonly T[]): T[] {
  const firstOpen = installments.findIndex((installment) => installment.status !== 'PAID');
  const start = firstOpen < 0 ? Math.max(installments.length - VISIBLE, 0) : Math.max(firstOpen - 1, 0);
  return installments.slice(start, start + VISIBLE);
}

export interface InstallmentWindow<T> {
  rows: T[];
  hiddenBeforeLast: number;
}

export function interestOnlyWindow<T extends { status: string }>(installments: readonly T[]): InstallmentWindow<T> {
  if (installments.length <= VISIBLE) return { rows: [...installments], hiddenBeforeLast: 0 };
  const last = installments[installments.length - 1] as T;
  const body = installments.slice(0, -1);
  const firstOpen = body.findIndex((installment) => installment.status !== 'PAID');
  const start = firstOpen < 0 ? Math.max(body.length - 3, 0) : Math.max(firstOpen - 1, 0);
  const rows = body.slice(start, start + 3);
  return { rows: [...rows, last], hiddenBeforeLast: body.length - start - rows.length };
}

export function overdueAgo(dueDate: string, today: string): string {
  const days = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${dueDate}T00:00:00Z`)) / DAY_MS);
  return days <= 1 ? 'Venció ayer' : `Venció hace ${days} días`;
}

const PLURAL: Record<LoanPlanFrequency, string> = {
  DAILY: 'Diarias',
  WEEKLY: 'Semanales',
  BIWEEKLY: 'Quincenales',
  MONTHLY: 'Mensuales',
};

const EACH: Record<LoanPlanFrequency, string> = {
  DAILY: 'todos los días',
  WEEKLY: 'cada semana',
  BIWEEKLY: 'cada 15 días',
  MONTHLY: 'cada mes',
};

export function planDescription(plan: Plan, today: string): string {
  if (plan.kind === 'INTEREST_ONLY') {
    return `Intereses ${plan.frequency === 'MONTHLY' ? `el ${Number(plan.firstDate.slice(8, 10))} de cada mes` : EACH[plan.frequency]}. El capital completo se paga el ${stamp(plan.lastDate, today)}, con la última.`;
  }
  return `${PLURAL[plan.frequency]} de ${loanMoney.format(plan.installmentAmount)} hasta el ${stamp(plan.lastDate, today)}. Cada una: ${loanMoney.format(plan.installmentCapital)} + ${loanMoney.format(plan.installmentInterest)}.`;
}

export function loanHeadline(loan: Pick<LoanDetail, 'principal' | 'loanDate' | 'plan'>, today: string): string {
  const plan = loan.plan;
  if (plan?.kind === 'INTEREST_ONLY') {
    return `Solo intereses · ${loanMoney.format(plan.installmentAmount)} ${
      plan.frequency === 'MONTHLY' ? `el ${Number(plan.firstDate.slice(8, 10))} de cada mes` : EACH[plan.frequency]
    }`;
  }
  const since = `desde el ${stamp(loan.loanDate, today)}`;
  const base = plan?.monthlyRate
    ? `${loanMoney.format(plan.capital)} al ${plan.monthlyRate.toLocaleString('es-CO')} % mensual`
    : loanMoney.format(plan?.capital ?? loan.principal);
  return `${base} · ${since}`;
}

const corePlan = (plan: Plan): LoanPlan => ({
  kind: plan.kind ?? 'EQUAL',
  finalDate: plan.finalDate ?? null,
  frequency: plan.frequency,
  installments: plan.installments,
  installmentAmount: plan.installmentAmount,
  total: plan.total,
  firstDate: plan.firstDate,
  monthlyRate: plan.monthlyRate,
});

type PlannedLoan = Pick<LoanDetail, 'principal' | 'outstanding' | 'interestPaid'> & { plan: Plan };

const standingOf = (loan: PlannedLoan) => ({
  paid: loan.plan.paid,
  interestPaid: loan.plan.interestPaid,
  outstanding: loan.outstanding,
});

export const nextInstallmentProposal = (loan: PlannedLoan, today: string): number | null =>
  nextInstallmentAmount(corePlan(loan.plan), loan.plan.capital, standingOf(loan), today);

export const installmentProposal = (loan: PlannedLoan, amount: number, today: string): LoanPaymentProposal =>
  proposeLoanPayment(corePlan(loan.plan), loan.plan.capital, standingOf(loan), amount, today);

export interface CoverLine {
  dueDate: string;
  covered: number;
  pending: number;
  status: 'OVERDUE' | 'UPCOMING';
}

export function coverLabel(cover: CoverLine, today: string, count: number): string {
  const day = stamp(cover.dueDate, today);
  if (cover.pending > 0) {
    return `${day} · ${cents(cover.covered) * 2 === cents(cover.covered + cover.pending) ? 'la mitad' : 'una parte'}`;
  }
  if (count === 1 && cover.status === 'OVERDUE') return `${day} · la más vieja sin pagar`;
  if (cover.status === 'OVERDUE') return `${day} · vencida`;
  return `${day} · ${cover.dueDate === today ? 'hoy' : 'por venir'}`;
}

const SHOWN_COVERS = 4;

export function shownCovers<T extends CoverLine>(covers: readonly T[]): T[] {
  return covers.length <= SHOWN_COVERS ? [...covers] : covers.slice(0, SHOWN_COVERS - 1);
}

export function hiddenCoversText(covers: readonly CoverLine[], today: string): string | null {
  if (covers.length <= SHOWN_COVERS) return null;
  const hidden = covers.slice(SHOWN_COVERS - 1);
  const total = hidden.reduce((sum, cover) => sum + cents(cover.covered), 0) / 100;
  const last = hidden[hidden.length - 1] as CoverLine;
  return `Y ${hidden.length} cuotas más, hasta el ${stamp(last.dueDate, today)}: ${loanMoney.format(total)}.`;
}

export function coverFooter(covers: readonly CoverLine[], overdue: number, today: string, paysOff = false): string | null {
  const last = covers[covers.length - 1];
  if (!last) return null;
  if (paysOff) return 'El préstamo queda pagado.';
  if (last.pending > 0) {
    return `Quedan ${loanMoney.format(last.pending)} pendientes de esa cuota; ${
      last.status === 'OVERDUE' ? 'sigue vencida' : `vence el ${stamp(last.dueDate, today)}`
    }.`;
  }
  const coveredOverdue = covers
    .filter((cover) => cover.status === 'OVERDUE')
    .reduce((total, cover) => total + cents(cover.covered), 0);
  return overdue > 0 && coveredOverdue >= cents(overdue) ? 'Quedas al día.' : null;
}

interface MethodRef {
  id: string;
}

export function preferredMethod(
  loan: { payments?: readonly { paymentMethod: MethodRef }[]; disbursement: { paymentMethod: MethodRef } | null },
  options: readonly MethodRef[],
): string {
  const usable = (id: string | undefined) => (id && options.some((option) => option.id === id) ? id : null);
  return usable(loan.payments?.[0]?.paymentMethod.id) ?? usable(loan.disbursement?.paymentMethod.id) ?? '';
}
