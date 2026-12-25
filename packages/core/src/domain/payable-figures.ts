import { addDaysToBusinessDay, businessDayKey } from './business-day.js';
import type { PurchasePayable } from './purchase-payable.js';

export const UPCOMING_DAYS = 7;

export interface PayableSupplier {
  id: string;
  name: string;
  taxId: string | null;
  isActive: boolean;
}

export interface PayableDebt {
  supplier: PayableSupplier;
  payable: PurchasePayable;
}

export interface UpcomingWindow {
  from: string;
  to: string;
}

export interface NextDue {
  dueDate: string;
  amount: number;
}

export interface SupplierBalance {
  supplier: PayableSupplier;
  balance: number;
  overdue: number;
  next: NextDue | null;
}

export interface AccountsPayableSummary {
  total: number;
  overdue: number;
  overdueSuppliers: number;
  suppliers: number;
  upcoming: UpcomingWindow & { amount: number; count: number };
}

const cents = (amount: number) => Math.round(amount * 100);

export function upcomingWindow(now: Date = new Date()): UpcomingWindow {
  const from = businessDayKey(now);
  return { from, to: addDaysToBusinessDay(from, UPCOMING_DAYS) };
}

function nextDueOf(
  installments: PurchasePayable['installments'],
  window: UpcomingWindow,
): { next: NextDue | null; upcomingCents: number; upcomingCount: number } {
  let upcomingCents = 0;
  let upcomingCount = 0;
  let next: { dueDate: string; cents: number } | null = null;
  for (const installment of installments) {
    if (installment.status !== 'UPCOMING') continue;
    const pending = cents(installment.pending);
    if (installment.dueDate <= window.to) {
      upcomingCents += pending;
      upcomingCount += 1;
    }
    if (next === null || installment.dueDate < next.dueDate) next = { dueDate: installment.dueDate, cents: pending };
    else if (installment.dueDate === next.dueDate) next.cents += pending;
  }
  return { next: next ? { dueDate: next.dueDate, amount: next.cents / 100 } : null, upcomingCents, upcomingCount };
}

export function accountsPayableOf(
  debts: PayableDebt[],
  now: Date = new Date(),
): { summary: AccountsPayableSummary; suppliers: SupplierBalance[] } {
  const window = upcomingWindow(now);
  const bySupplier = new Map<
    string,
    { supplier: PayableSupplier; balance: number; overdue: number; next: { dueDate: string; cents: number } | null }
  >();
  let upcomingCents = 0;
  let upcomingCount = 0;

  for (const { supplier, payable } of debts) {
    const balance = cents(payable.balance);
    if (payable.paymentStatus !== 'OWING' || balance <= 0) continue;
    const { next, upcomingCents: upcoming, upcomingCount: count } = nextDueOf(payable.installments, window);
    upcomingCents += upcoming;
    upcomingCount += count;
    const entry = bySupplier.get(supplier.id) ?? { supplier, balance: 0, overdue: 0, next: null };
    entry.balance += balance;
    entry.overdue += cents(payable.overdue);
    if (next) {
      const nextCents = cents(next.amount);
      if (entry.next === null || next.dueDate < entry.next.dueDate) entry.next = { dueDate: next.dueDate, cents: nextCents };
      else if (next.dueDate === entry.next.dueDate) entry.next.cents += nextCents;
    }
    bySupplier.set(supplier.id, entry);
  }

  const suppliers = [...bySupplier.values()]
    .map(({ supplier, balance, overdue, next }) => ({
      supplier,
      balanceCents: balance,
      overdueCents: overdue,
      next: next ? { dueDate: next.dueDate, amount: next.cents / 100 } : null,
    }))
    .sort(
      (a, b) =>
        Number(b.overdueCents > 0) - Number(a.overdueCents > 0) ||
        b.overdueCents - a.overdueCents ||
        b.balanceCents - a.balanceCents ||
        a.supplier.name.localeCompare(b.supplier.name, 'es') ||
        a.supplier.id.localeCompare(b.supplier.id),
    );

  return {
    summary: {
      total: suppliers.reduce((sum, row) => sum + row.balanceCents, 0) / 100,
      overdue: suppliers.reduce((sum, row) => sum + row.overdueCents, 0) / 100,
      overdueSuppliers: suppliers.filter((row) => row.overdueCents > 0).length,
      suppliers: suppliers.length,
      upcoming: { ...window, amount: upcomingCents / 100, count: upcomingCount },
    },
    suppliers: suppliers.map((row) => ({
      supplier: row.supplier,
      balance: row.balanceCents / 100,
      overdue: row.overdueCents / 100,
      next: row.next,
    })),
  };
}
