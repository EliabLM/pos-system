interface Amount {
  toString(): string;
}

export type LoanStatus = 'OPEN' | 'PAID';

export interface LoanFiguresInput {
  principal: Amount;
  disbursedAmount: Amount | null;
  capitalPayments?: readonly Amount[];
  discounts?: readonly Amount[];
}

export interface LoanFigures {
  capitalPaid: number;
  discounted: number;
  outstanding: number;
  deducted: number;
  status: LoanStatus;
}

export interface LoansSummary {
  outstanding: number;
  open: number;
  paid: number;
}

const cents = (amount: Amount): number => Math.round(Number(amount.toString()) * 100);
const sum = (amounts: readonly Amount[]): number => amounts.reduce<number>((total, amount) => total + cents(amount), 0);

export function loanFigures({ principal, disbursedAmount, capitalPayments = [], discounts = [] }: LoanFiguresInput): LoanFigures {
  const principalCents = cents(principal);
  const paidCents = sum(capitalPayments);
  const discountedCents = sum(discounts);
  const outstandingCents = Math.max(principalCents - paidCents - discountedCents, 0);
  return {
    capitalPaid: paidCents / 100,
    discounted: discountedCents / 100,
    outstanding: outstandingCents / 100,
    deducted: disbursedAmount === null ? 0 : (principalCents - cents(disbursedAmount)) / 100,
    status: outstandingCents === 0 ? 'PAID' : 'OPEN',
  };
}

export function loansSummary(loans: readonly Pick<LoanFigures, 'outstanding' | 'status'>[]): LoansSummary {
  const open = loans.filter((loan) => loan.status === 'OPEN');
  return {
    outstanding: open.reduce((total, loan) => total + Math.round(loan.outstanding * 100), 0) / 100,
    open: open.length,
    paid: loans.length - open.length,
  };
}

export const committedCents = (figures: Pick<LoanFigures, 'capitalPaid' | 'discounted'>): number =>
  Math.round(figures.capitalPaid * 100) + Math.round(figures.discounted * 100);
