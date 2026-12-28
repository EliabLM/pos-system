import { addDaysToBusinessDay, businessDayKey } from './business-day.js';
import { upcomingWindow, type PayableSupplier, type UpcomingWindow } from './payable-figures.js';
import { loansDue, type DueLoan, type LoansDue } from './loan-due.js';
import type { PurchasePayable } from './purchase-payable.js';
import { receivablesDue, receivableTriggers, type DueReceivable, type ReceivablesDue } from './receivables-due.js';

export const DUE_NOTICE_LEAD_DAYS = 3;
export const DUE_NOTICE_BLOCK_LIMIT = 10;
export const DUE_NOTICE_FIRST_HOUR = 7;
export const DUE_NOTICE_LAST_HOUR = 12;

const OFFSET_MS = 5 * 60 * 60 * 1000;
const MONDAY = 1;

export type DueNoticeReason = 'DUE_SOON' | 'DUE_TODAY' | 'DUE_YESTERDAY' | 'MONDAY_OVERDUE' | 'FIRST_MORNING';

export interface DueNoticeDebt {
  supplier: PayableSupplier;
  purchaseNumber: string;
  kind: 'PURCHASE' | 'OPENING_BALANCE';
  payable: PurchasePayable;
}

export interface DueNoticeItem {
  supplierName: string;
  purchaseNumber: string;
  kind: DueNoticeDebt['kind'];
  dueDate: string;
  pending: number;
}

export interface DueNoticeBlock {
  total: number;
  count: number;
  items: DueNoticeItem[];
  more: number;
}

export interface DueNotice {
  day: string;
  reasons: DueNoticeReason[];
  installments: number;
  overdue: DueNoticeBlock;
  upcoming: DueNoticeBlock & UpcomingWindow;
  loans?: LoansDue;
  receivables?: ReceivablesDue;
}

interface PendingInstallment extends DueNoticeItem {
  number: number;
  overdue: boolean;
}

const cents = (amount: number) => Math.round(amount * 100);

export function isDueNoticeHour(now: Date): boolean {
  const hour = new Date(now.getTime() - OFFSET_MS).getUTCHours();
  return hour >= DUE_NOTICE_FIRST_HOUR && hour < DUE_NOTICE_LAST_HOUR;
}

export function isFirstMorningAfter(verifiedAt: Date | null, now: Date): boolean {
  return verifiedAt !== null && addDaysToBusinessDay(businessDayKey(verifiedAt), 1) === businessDayKey(now);
}

const isMonday = (day: string) => new Date(`${day}T00:00:00.000Z`).getUTCDay() === MONDAY;

function pendingInstallments(debts: DueNoticeDebt[], window: UpcomingWindow): PendingInstallment[] {
  return debts.flatMap(({ supplier, purchaseNumber, kind, payable }) => {
    if (payable.paymentStatus !== 'OWING' || payable.balance <= 0) return [];
    return payable.installments
      .filter((installment) => installment.status === 'OVERDUE' || (installment.status === 'UPCOMING' && installment.dueDate <= window.to))
      .map((installment) => ({
        supplierName: supplier.name,
        purchaseNumber,
        kind,
        dueDate: installment.dueDate,
        pending: installment.pending,
        number: installment.number,
        overdue: installment.status === 'OVERDUE',
      }));
  });
}

function blockOf(installments: PendingInstallment[]): DueNoticeBlock {
  const sorted = [...installments].sort(
    (a, b) =>
      a.dueDate.localeCompare(b.dueDate) ||
      a.supplierName.localeCompare(b.supplierName, 'es') ||
      a.purchaseNumber.localeCompare(b.purchaseNumber) ||
      a.number - b.number,
  );
  return {
    total: sorted.reduce((sum, installment) => sum + cents(installment.pending), 0) / 100,
    count: sorted.length,
    items: sorted.slice(0, DUE_NOTICE_BLOCK_LIMIT).map(({ supplierName, purchaseNumber, kind, dueDate, pending }) => ({
      supplierName,
      purchaseNumber,
      kind,
      dueDate,
      pending,
    })),
    more: Math.max(sorted.length - DUE_NOTICE_BLOCK_LIMIT, 0),
  };
}

export interface DueNoticeOptions {
  firstMorning?: boolean;
  loans?: readonly DueLoan[];
  receivables?: readonly DueReceivable[];
}

interface LoanTriggers {
  scheduled: Set<string>;
  dailyOldest: Set<string>;
}

function loanTriggers(loans: readonly DueLoan[], window: UpcomingWindow): LoanTriggers {
  const scheduled = new Set<string>();
  const dailyOldest = new Set<string>();
  for (const loan of loans) {
    if (loan.frequency === 'DAILY') {
      const oldest = loan.installments.find((installment) => installment.status !== 'PAID');
      if (oldest) dailyOldest.add(oldest.dueDate);
      continue;
    }
    for (const installment of loan.installments) {
      if (installment.status === 'OVERDUE' || (installment.status === 'UPCOMING' && installment.dueDate <= window.to)) {
        scheduled.add(installment.dueDate);
      }
    }
  }
  return { scheduled, dailyOldest };
}

export function dueNoticeOf(
  debts: DueNoticeDebt[],
  now: Date = new Date(),
  { firstMorning = false, loans = [], receivables = [] }: DueNoticeOptions = {},
): DueNotice | null {
  const day = businessDayKey(now);
  const window = upcomingWindow(now);
  const installments = pendingInstallments(debts, window);
  const overdue = installments.filter((installment) => installment.overdue);
  const upcoming = installments.filter((installment) => !installment.overdue);
  const loanFigures = loans.length > 0 ? loansDue(loans, now) : null;
  const { scheduled, dailyOldest } = loanTriggers(loans, window);
  const loanCount = loanFigures ? loanFigures.overdue.count + loanFigures.upcoming.count : 0;
  const dueOn = (date: string) => installments.some((installment) => installment.dueDate === date) || scheduled.has(date);
  const overdueLoans = loanFigures !== null && loanFigures.overdue.count > 0;
  const fromSales = receivableTriggers(receivables, now);

  const yesterday = addDaysToBusinessDay(day, -1);
  const reasons: DueNoticeReason[] = [];
  if (dueOn(addDaysToBusinessDay(day, DUE_NOTICE_LEAD_DAYS))) reasons.push('DUE_SOON');
  if (dueOn(day)) reasons.push('DUE_TODAY');
  if (dueOn(yesterday) || dailyOldest.has(yesterday) || fromSales.dueYesterday) reasons.push('DUE_YESTERDAY');
  if (isMonday(day) && (overdue.length > 0 || overdueLoans || fromSales.recentOverdue)) reasons.push('MONDAY_OVERDUE');
  if (firstMorning && (installments.length + loanCount > 0 || fromSales.any)) reasons.push('FIRST_MORNING');
  if (reasons.length === 0) return null;
  const receivableFigures = receivablesDue(receivables, now);
  const owed = receivableFigures.overdue.customers + receivableFigures.upcoming.customers > 0;

  return {
    day,
    reasons,
    installments: installments.length + loanCount,
    overdue: blockOf(overdue),
    upcoming: { ...window, ...blockOf(upcoming) },
    ...(loanFigures ? { loans: loanFigures } : {}),
    ...(owed ? { receivables: receivableFigures } : {}),
  };
}
