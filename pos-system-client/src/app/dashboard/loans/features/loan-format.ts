import type { Loan, LoanPlanRequest, RecordLoanRequest, UpdateLoanRequest } from '@pos/dto-types';
import { shortDay } from '../../accounts-payable/features/accounts-payable';
import { formatPurchaseMoney } from '../../purchases/features/purchase-payments';

export const formatLoanMoney = formatPurchaseMoney;

export interface LoanDraft {
  lender: string;
  principal: number;
  loanDate: string;
  notes: string;
  received: boolean;
  disbursedOn: string;
  paymentMethodId: string;
  lessDelivered: boolean;
  disbursedAmount: number;
}

export type LoanDraftErrors = Record<
  'lender' | 'principal' | 'loanDate' | 'disbursedOn' | 'paymentMethodId' | 'disbursedAmount',
  string | null
>;

export const emptyLoanDraft = (today: string): LoanDraft => ({
  lender: '',
  principal: NaN,
  loanDate: today,
  notes: '',
  received: true,
  disbursedOn: today,
  paymentMethodId: '',
  lessDelivered: false,
  disbursedAmount: NaN,
});

export function loanDraftOf(loan: Loan, today: string): LoanDraft {
  const disbursement = loan.disbursement;
  return {
    lender: loan.lender,
    principal: loan.principal,
    loanDate: loan.loanDate,
    notes: loan.notes ?? '',
    received: disbursement !== null,
    disbursedOn: disbursement?.date ?? today,
    paymentMethodId: disbursement?.paymentMethod.id ?? '',
    lessDelivered: (disbursement?.deducted ?? 0) > 0,
    disbursedAmount: disbursement?.amount ?? NaN,
  };
}

const futureText = (today: string) => `No puede ser futura. Hoy es ${shortDay(today, true)}.`;

export function loanDraftErrors(draft: LoanDraft, today: string): LoanDraftErrors {
  const validPrincipal = !Number.isNaN(draft.principal) && draft.principal > 0;
  const loanDate = !draft.loanDate ? 'Escoge la fecha del préstamo' : draft.loanDate > today ? futureText(today) : null;
  const received = (message: string | null) => (draft.received ? message : null);
  const delivered = draft.lessDelivered
    ? Number.isNaN(draft.disbursedAmount) || draft.disbursedAmount <= 0
      ? 'Escribe cuánto te entregaron'
      : validPrincipal && draft.disbursedAmount > draft.principal
        ? 'No puede superar el capital'
        : null
    : null;
  return {
    lender: draft.lender.trim() ? null : 'Escribe quién te prestó',
    principal: validPrincipal ? null : 'Escribe el capital',
    loanDate,
    disbursedOn: received(
      !draft.disbursedOn
        ? 'Escoge la fecha de la entrada'
        : draft.disbursedOn > today
          ? futureText(today)
          : draft.loanDate && draft.disbursedOn < draft.loanDate
            ? 'No puede ser antes del préstamo'
            : null,
    ),
    paymentMethodId: received(draft.paymentMethodId ? null : 'Escoge el medio de pago'),
    disbursedAmount: received(delivered),
  };
}

const disbursementOf = (draft: LoanDraft) =>
  draft.received
    ? {
        date: draft.disbursedOn,
        paymentMethodId: draft.paymentMethodId,
        amount: draft.lessDelivered ? draft.disbursedAmount : draft.principal,
      }
    : null;

export function loanRequest(draft: LoanDraft, plan: LoanPlanRequest | null = null): RecordLoanRequest {
  return {
    lender: draft.lender.trim(),
    principal: draft.principal,
    loanDate: draft.loanDate,
    notes: draft.notes.trim() || null,
    disbursement: disbursementOf(draft),
    ...(plan ? { plan } : {}),
  };
}

export function loanChanges(loan: Loan, draft: LoanDraft): UpdateLoanRequest {
  const request = loanRequest(draft);
  const before = loan.disbursement;
  const after = request.disbursement ?? null;
  const sameDisbursement =
    before === null
      ? after === null
      : after !== null &&
        after.date === before.date &&
        after.paymentMethodId === before.paymentMethod.id &&
        after.amount === before.amount;
  return {
    ...(request.lender !== loan.lender ? { lender: request.lender } : {}),
    ...(request.principal !== loan.principal ? { principal: request.principal } : {}),
    ...(request.loanDate !== loan.loanDate ? { loanDate: request.loanDate } : {}),
    ...((request.notes ?? null) !== loan.notes ? { notes: request.notes ?? null } : {}),
    ...(sameDisbursement ? {} : { disbursement: after }),
  };
}

export interface LoanEdit {
  draft: LoanDraft;
  changes: (draft: LoanDraft) => UpdateLoanRequest;
}

export function openLoanEdit(loan: Loan, today: string): LoanEdit {
  const opened = structuredClone(loan);
  return { draft: loanDraftOf(opened, today), changes: (draft) => loanChanges(opened, draft) };
}

export function moveActiveOption(key: 'ArrowDown' | 'ArrowUp', active: number, count: number): number {
  if (count === 0) return -1;
  if (key === 'ArrowDown') return active < 0 || active >= count - 1 ? 0 : active + 1;
  return active <= 0 ? count - 1 : active - 1;
}

export function deductedText(principal: number, delivered: number, loanDate: string): string {
  return `Te descontaron ${formatLoanMoney(principal - delivered)}. Cuentan como intereses y otros cobros del ${shortDay(loanDate)}. La entrada es de ${formatLoanMoney(delivered)} y debes ${formatLoanMoney(principal)}.`;
}

const CADENCE: Record<NonNullable<Loan['plan']>['frequency'], string> = {
  DAILY: 'cuota diaria',
  WEEKLY: 'cuota semanal',
  BIWEEKLY: 'cuota quincenal',
  MONTHLY: 'cuota mensual',
};

export function loanSubtitle(loan: Pick<Loan, 'notes' | 'status'> & { plan?: Pick<NonNullable<Loan['plan']>, 'frequency'> | null }): string {
  const state = loan.status === 'PAID' ? 'pagado' : loan.plan ? CADENCE[loan.plan.frequency] : 'sin plan';
  if (loan.notes) return `${loan.notes} · ${state}`;
  if (loan.status === 'PAID') return 'Pagado';
  return loan.plan ? `${state.charAt(0).toUpperCase()}${state.slice(1)}` : 'Sin plan de cuotas';
}

export function nextInstallmentText(
  loan: Pick<Loan, 'status'> & { plan: Pick<NonNullable<Loan['plan']>, 'nextDue'> | null },
  today: string,
): string {
  const next = loan.status === 'OPEN' ? loan.plan?.nextDue : null;
  return next ? `${next.dueDate === today ? 'Hoy' : shortDay(next.dueDate)} · ${formatLoanMoney(next.pending)}` : '—';
}

export const openCountText = (count: number): string =>
  count === 1 ? '1 préstamo abierto' : `${count} préstamos abiertos`;

export { shortDay };
