import { addDaysToBusinessDay } from './business-day.js';
import { upcomingWindow, type UpcomingWindow } from './payable-figures.js';
import { accountsReceivableOf, dueStateOf, receivableName, type ReceivableDebt } from './receivable-figures.js';

export const RECEIVABLE_TRIGGER_DAYS = 90;
export const RECEIVABLE_BLOCK_LIMIT = 10;

export type DueReceivable = ReceivableDebt;

export interface ReceivableLine {
  customerName: string | null;
  sales: number;
  oldestDueDate: string;
  balance: number;
}

export interface ReceivableBlock {
  total: number;
  customers: number;
  sales: number;
  lines: ReceivableLine[];
  more: number;
}

export interface ReceivablesDue {
  overdue: ReceivableBlock;
  upcoming: ReceivableBlock & UpcomingWindow;
}

const cents = (amount: number) => Math.round(amount * 100);

function blockOf(debts: readonly DueReceivable[], now: Date): ReceivableBlock {
  const { summary, customers } = accountsReceivableOf([...debts], now);
  const lines = customers.flatMap((row) =>
    row.oldestDueDate === null
      ? []
      : [{ customerName: receivableName(row.customer), sales: row.salesCount + row.openingBalancesCount, oldestDueDate: row.oldestDueDate, balance: row.balance }],
  );
  return {
    total: summary.total,
    customers: summary.customers,
    sales: debts.filter((debt) => cents(debt.balance) > 0).length,
    lines: lines.slice(0, RECEIVABLE_BLOCK_LIMIT),
    more: Math.max(lines.length - RECEIVABLE_BLOCK_LIMIT, 0),
  };
}

export function receivablesDue(debts: readonly DueReceivable[], now: Date = new Date()): ReceivablesDue {
  const inState = (state: 'OVERDUE' | 'UPCOMING') => debts.filter((debt) => dueStateOf(debt.dueDate, now) === state);
  return {
    overdue: blockOf(inState('OVERDUE'), now),
    upcoming: { ...upcomingWindow(now), ...blockOf(inState('UPCOMING'), now) },
  };
}

export interface ReceivableTriggers {
  dueYesterday: boolean;
  recentOverdue: boolean;
  any: boolean;
}

export function receivableTriggers(debts: readonly DueReceivable[], now: Date = new Date()): ReceivableTriggers {
  const { from: today } = upcomingWindow(now);
  const owing = debts.flatMap((debt) =>
    debt.dueDate !== null && cents(debt.balance) > 0 ? [{ dueDate: debt.dueDate, state: dueStateOf(debt.dueDate, now) }] : [],
  );
  const yesterday = addDaysToBusinessDay(today, -1);
  const oldestCounted = addDaysToBusinessDay(today, -RECEIVABLE_TRIGGER_DAYS);
  return {
    dueYesterday: owing.some((debt) => debt.dueDate === yesterday),
    recentOverdue: owing.some((debt) => debt.state === 'OVERDUE' && debt.dueDate >= oldestCounted),
    any: owing.some((debt) => debt.state === 'OVERDUE' || debt.state === 'UPCOMING'),
  };
}
