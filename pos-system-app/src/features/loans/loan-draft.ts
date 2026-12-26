import type { Loan, RecordLoanRequest, UpdateLoanRequest } from '@pos/dto-types';

import { shortDay, typedAmount, typedDay } from '../expenses/format';
import { parseAmount } from '../shift/format';
import { parseDay } from '../shift/parse-day';

export const loanMoney = new Intl.NumberFormat('es-CO', {
  style: 'currency',
  currency: 'COP',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

export interface LoanDraft {
  lender: string;
  principal: string;
  loanDate: string;
  notes: string;
  received: boolean;
  disbursedOn: string;
  paymentMethodId: string;
  lessDelivered: boolean;
  disbursedAmount: string;
}

export type LoanErrors = Record<
  'lender' | 'principal' | 'loanDate' | 'disbursedOn' | 'paymentMethodId' | 'disbursedAmount',
  string | null
>;

export const emptyDraft = (today: string): LoanDraft => ({
  lender: '',
  principal: '',
  loanDate: typedDay(today),
  notes: '',
  received: true,
  disbursedOn: typedDay(today),
  paymentMethodId: '',
  lessDelivered: false,
  disbursedAmount: '',
});

export function draftOf(loan: Loan, today: string): LoanDraft {
  const disbursement = loan.disbursement;
  return {
    lender: loan.lender,
    principal: typedAmount.format(loan.principal),
    loanDate: typedDay(loan.loanDate),
    notes: loan.notes ?? '',
    received: disbursement !== null,
    disbursedOn: typedDay(disbursement?.date ?? today),
    paymentMethodId: disbursement?.paymentMethod.id ?? '',
    lessDelivered: (disbursement?.deducted ?? 0) > 0,
    disbursedAmount: disbursement ? typedAmount.format(disbursement.amount) : '',
  };
}

const todayText = (today: string) => `No puede ser futura. Hoy es ${shortDay(today).slice(0, -5)}.`;

function dayProblem(text: string, day: string | null, today: string, empty: string): string | null {
  if (!text.trim()) return empty;
  if (!day) return 'Escribe la fecha como DD/MM/AAAA';
  return day > today ? todayText(today) : null;
}

export function checkLoan(
  draft: LoanDraft,
  today: string,
): { errors: LoanErrors; request: RecordLoanRequest | null } {
  const principal = parseAmount(draft.principal);
  const loanDay = parseDay(draft.loanDate);
  const entryDay = parseDay(draft.disbursedOn);
  const validPrincipal = principal !== null && principal > 0;
  const delivered = parseAmount(draft.disbursedAmount);
  const received = (message: string | null) => (draft.received ? message : null);

  const entryProblem =
    dayProblem(draft.disbursedOn, entryDay, today, 'Escoge la fecha de la entrada') ??
    (entryDay && loanDay && entryDay < loanDay ? 'No puede ser antes del préstamo' : null);
  const deliveredProblem = !draft.lessDelivered
    ? null
    : delivered === null || delivered <= 0
      ? 'Escribe cuánto te entregaron'
      : validPrincipal && delivered > principal
        ? 'No puede superar el capital'
        : null;

  const errors: LoanErrors = {
    lender: draft.lender.trim() ? null : 'Escribe quién te prestó',
    principal: validPrincipal ? null : 'Escribe el capital',
    loanDate: dayProblem(draft.loanDate, loanDay, today, 'Escoge la fecha del préstamo'),
    disbursedOn: received(entryProblem),
    paymentMethodId: received(draft.paymentMethodId ? null : 'Escoge el medio de pago'),
    disbursedAmount: received(deliveredProblem),
  };
  if (Object.values(errors).some(Boolean) || !validPrincipal || !loanDay) return { errors, request: null };

  const amount = draft.lessDelivered && delivered !== null ? delivered : principal;
  return {
    errors,
    request: {
      lender: draft.lender.trim(),
      principal,
      loanDate: loanDay,
      notes: draft.notes.trim() || null,
      disbursement:
        draft.received && entryDay ? { date: entryDay, paymentMethodId: draft.paymentMethodId, amount } : null,
    },
  };
}

export function changesOf(loan: Loan, next: RecordLoanRequest): UpdateLoanRequest {
  const before = loan.disbursement;
  const after = next.disbursement ?? null;
  const sameEntry =
    before === null
      ? after === null
      : after !== null &&
        after.date === before.date &&
        after.paymentMethodId === before.paymentMethod.id &&
        after.amount === before.amount;
  return {
    ...(next.lender !== loan.lender ? { lender: next.lender } : {}),
    ...(next.principal !== loan.principal ? { principal: next.principal } : {}),
    ...(next.loanDate !== loan.loanDate ? { loanDate: next.loanDate } : {}),
    ...((next.notes ?? null) !== loan.notes ? { notes: next.notes ?? null } : {}),
    ...(sameEntry ? {} : { disbursement: after }),
  };
}

export const deductedText = (principal: number, delivered: number, loanDate: string) =>
  `Te descontaron ${loanMoney.format(principal - delivered)}. Cuentan como intereses y otros cobros del ${shortDay(loanDate)}. La entrada es de ${loanMoney.format(delivered)} y debes ${loanMoney.format(principal)}.`;

export const openCountText = (count: number) => (count === 1 ? '1 préstamo abierto' : `${count} préstamos abiertos`);

export const loanSubtitle = (loan: Pick<Loan, 'status' | 'principal' | 'loanDate'>) =>
  loan.status === 'PAID'
    ? `Prestó ${loanMoney.format(loan.principal)} · ${shortDay(loan.loanDate)}`
    : 'Sin plan · nunca sale vencido';

const cuotas = (count: number) => (count === 1 ? '1 cuota' : `${count} cuotas`);

export const overdueText = (count: number) => (count === 0 ? 'Nada vencido' : cuotas(count));

export const upcomingText = (count: number, todayCount: number) =>
  count === 0 ? 'Ninguna cuota' : todayCount > 0 ? `${cuotas(count)}, hoy incluida` : cuotas(count);

export const nextInstallmentText = (next: { dueDate: string; pending: number } | null, today: string) =>
  next
    ? `Próxima: ${next.dueDate === today ? 'Hoy' : shortDay(next.dueDate)} · ${loanMoney.format(next.pending)}`
    : 'Sin cuotas por venir';
