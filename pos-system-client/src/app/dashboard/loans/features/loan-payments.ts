import type { Loan, LoanPayment, RecordLoanPaymentRequest, UpdateLoanPaymentRequest } from '@pos/dto-types';
import { formatLoanMoney } from './loan-format';

export interface PaymentDraft {
  amount: number;
  interest: number;
  paymentDate: string;
  paymentMethodId: string;
  notes: string;
}

export type PaymentDraftErrors = Record<'amount' | 'interest' | 'paymentDate' | 'paymentMethodId', string | null>;

const cents = (value: number) => (Number.isNaN(value) ? 0 : Math.round(value * 100));

export const capitalOf = (draft: Pick<PaymentDraft, 'amount' | 'interest'>): number =>
  Number.isNaN(draft.amount) ? 0 : (cents(draft.amount) - cents(draft.interest)) / 100;

export const emptyPaymentDraft = (today: string): PaymentDraft => ({
  amount: NaN,
  interest: 0,
  paymentDate: today,
  paymentMethodId: '',
  notes: '',
});

export const paymentDraftOf = (payment: LoanPayment): PaymentDraft => ({
  amount: payment.amount,
  interest: payment.interest,
  paymentDate: payment.paymentDate,
  paymentMethodId: payment.paymentMethod.id,
  notes: payment.notes ?? '',
});

export function paymentErrors(draft: PaymentDraft, capitalRoom: number, today: string): PaymentDraftErrors {
  const validAmount = !Number.isNaN(draft.amount) && draft.amount > 0;
  const negativeInterest = cents(draft.interest) < 0;
  const interestOver = validAmount && cents(draft.interest) > cents(draft.amount);
  const capitalOver = validAmount && !interestOver && !negativeInterest && cents(capitalOf(draft)) > cents(capitalRoom);
  return {
    amount: !validAmount
      ? 'Escribe el monto del pago'
      : capitalOver
        ? `La parte de capital no puede pasar del capital que debes: ${formatLoanMoney(capitalRoom)}`
        : null,
    interest: negativeInterest
      ? 'Los intereses no pueden ser negativos: el capital no puede pasar del monto'
      : interestOver
        ? 'Los intereses no pueden superar el monto del pago'
        : null,
    paymentDate: !draft.paymentDate
      ? 'Escoge la fecha del pago'
      : draft.paymentDate > today
        ? 'Puede ser pasada, nunca futura.'
        : null,
    paymentMethodId: draft.paymentMethodId ? null : 'Escoge el medio de pago',
  };
}

export const paymentRequest = (draft: PaymentDraft, payOff = false): RecordLoanPaymentRequest => ({
  amount: draft.amount,
  interest: Number.isNaN(draft.interest) ? 0 : draft.interest,
  paymentDate: draft.paymentDate,
  paymentMethodId: draft.paymentMethodId,
  notes: draft.notes.trim() || null,
  ...(payOff ? { payOff: true } : {}),
});

export function paymentChanges(payment: LoanPayment, draft: PaymentDraft): UpdateLoanPaymentRequest {
  const next = paymentRequest(draft);
  return {
    ...(next.amount !== payment.amount ? { amount: next.amount } : {}),
    ...(next.interest !== payment.interest ? { interest: next.interest } : {}),
    ...(next.paymentDate !== payment.paymentDate ? { paymentDate: next.paymentDate } : {}),
    ...(next.paymentMethodId !== payment.paymentMethod.id ? { paymentMethodId: next.paymentMethodId } : {}),
    ...((next.notes ?? null) !== payment.notes ? { notes: next.notes ?? null } : {}),
  };
}

export const payOffTotal = (outstanding: number, interest: number): number => (cents(outstanding) + cents(interest)) / 100;

export const savedPaymentText = (
  amount: number,
  loan: Pick<Loan, 'outstanding' | 'status'>,
  verb: 'guardado' | 'corregido' | 'borrado' = 'guardado',
): string =>
  loan.status === 'PAID'
    ? `Pago de ${formatLoanMoney(amount)} ${verb}. El préstamo quedó pagado.`
    : `Pago de ${formatLoanMoney(amount)} ${verb}. Capital que debes: ${formatLoanMoney(loan.outstanding)}.`;
