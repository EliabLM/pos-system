import type { Loan, LoanPayment, RecordLoanPaymentRequest, UpdateLoanPaymentRequest } from '@pos/dto-types';

import { typedAmount, typedDay } from '../expenses/format';
import { parseAmount } from '../shift/format';
import { parseDay } from '../shift/parse-day';
import { loanMoney } from './loan-draft';

export interface PaymentDraft {
  amount: string;
  interest: string;
  paymentDate: string;
  paymentMethodId: string;
  notes: string;
}

export type PaymentErrors = Record<'amount' | 'interest' | 'paymentDate' | 'paymentMethodId', string | null>;

const cents = (value: number) => Math.round(value * 100);

export const emptyPaymentDraft = (today: string): PaymentDraft => ({
  amount: '',
  interest: '',
  paymentDate: typedDay(today),
  paymentMethodId: '',
  notes: '',
});

export const paymentDraftOf = (payment: LoanPayment): PaymentDraft => ({
  amount: typedAmount.format(payment.amount),
  interest: typedAmount.format(payment.interest),
  paymentDate: typedDay(payment.paymentDate),
  paymentMethodId: payment.paymentMethod.id,
  notes: payment.notes ?? '',
});

const signed = (text: string): number | null => {
  const negative = text.trim().startsWith('-');
  const value = parseAmount(negative ? text.trim().slice(1) : text);
  return value === null ? null : negative ? -value : value;
};

export function interestFromCapital(amountText: string, capitalText: string): string | null {
  const amount = parseAmount(amountText);
  if (amount === null) return null;
  const capital = capitalText.trim() ? parseAmount(capitalText) : 0;
  if (capital === null) return null;
  return typedAmount.format((cents(amount) - cents(capital)) / 100);
}

export const capitalText = (draft: Pick<PaymentDraft, 'amount' | 'interest'>): string => {
  const amount = parseAmount(draft.amount);
  const interest = draft.interest.trim() ? signed(draft.interest) : 0;
  if (amount === null || interest === null) return '';
  return typedAmount.format((cents(amount) - cents(interest)) / 100);
};

export const payOffTotal = (outstanding: number, interest: number): number => (cents(outstanding) + cents(interest)) / 100;

interface Context {
  room: number;
  today: string;
  payOff: boolean;
}

export function checkPayment(
  draft: PaymentDraft,
  { room, today, payOff }: Context,
): { errors: PaymentErrors; request: RecordLoanPaymentRequest | null } {
  const day = parseDay(draft.paymentDate);
  const interestTyped = draft.interest.trim() ? signed(draft.interest) : payOff ? null : 0;
  const interest = interestTyped ?? NaN;
  const typedTotal = parseAmount(draft.amount);
  const amount = payOff ? (Number.isNaN(interest) ? NaN : payOffTotal(room, interest)) : (typedTotal ?? NaN);

  const validAmount = !Number.isNaN(amount) && amount > 0;
  const negative = !Number.isNaN(interest) && cents(interest) < 0;
  const over = validAmount && !Number.isNaN(interest) && cents(interest) > cents(amount);
  const capitalOver =
    validAmount && !negative && !over && !Number.isNaN(interest) && cents(amount) - cents(interest) > cents(room);
  const interestBad = draft.interest.trim() && interestTyped === null;

  const errors: PaymentErrors = {
    amount: payOff
      ? null
      : !validAmount
        ? 'Escribe el monto del pago'
        : capitalOver
          ? `La parte de capital no puede pasar del capital que debes: ${loanMoney.format(room)}`
          : null,
    interest: payOff && interestTyped === null
      ? 'Escribe lo que te cobren al cerrar, o $ 0'
      : interestBad
        ? 'Escribe los intereses como un monto'
        : negative
          ? 'Los intereses no pueden ser negativos: el capital no puede pasar del monto'
          : over
            ? 'Los intereses no pueden superar el monto del pago'
            : null,
    paymentDate: !draft.paymentDate.trim()
      ? 'Escoge la fecha del pago'
      : !day
        ? 'Escribe la fecha como DD/MM/AAAA'
        : day > today
          ? 'Puede ser pasada, nunca futura.'
          : null,
    paymentMethodId: draft.paymentMethodId ? null : 'Escoge el medio de pago',
  };
  if (Object.values(errors).some(Boolean) || !validAmount || !day || Number.isNaN(interest)) {
    return { errors, request: null };
  }
  return {
    errors,
    request: {
      amount,
      interest,
      paymentDate: day,
      paymentMethodId: draft.paymentMethodId,
      notes: draft.notes.trim() || null,
      ...(payOff ? { payOff: true } : {}),
    },
  };
}

export function paymentChanges(payment: LoanPayment, next: RecordLoanPaymentRequest): UpdateLoanPaymentRequest {
  return {
    ...(cents(next.amount) !== cents(payment.amount) ? { amount: next.amount } : {}),
    ...(cents(next.interest ?? 0) !== cents(payment.interest) ? { interest: next.interest ?? 0 } : {}),
    ...(next.paymentDate !== payment.paymentDate ? { paymentDate: next.paymentDate } : {}),
    ...(next.paymentMethodId !== payment.paymentMethod.id ? { paymentMethodId: next.paymentMethodId } : {}),
    ...((next.notes ?? null) !== payment.notes ? { notes: next.notes ?? null } : {}),
  };
}

export const savedPaymentText = (
  amount: number,
  loan: Pick<Loan, 'outstanding' | 'status'>,
  verb: 'guardado' | 'corregido' | 'borrado' = 'guardado',
): string =>
  loan.status === 'PAID'
    ? `Pago de ${loanMoney.format(amount)} ${verb}. El préstamo quedó pagado.`
    : `Pago de ${loanMoney.format(amount)} ${verb}. Capital que debes: ${loanMoney.format(loan.outstanding)}.`;
