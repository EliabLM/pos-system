import { addDaysToBusinessDay } from './business-day.js';
import { upcomingWindow, type UpcomingWindow } from './payable-figures.js';

export const RECEIVABLE_TRIGGER_DAYS = 90;
export const RECEIVABLE_BLOCK_LIMIT = 10;

export interface DueReceivable {
  customerId: string | null;
  customerName: string | null;
  dueDate: string;
  balance: number;
}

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

interface Group {
  customerName: string | null;
  sales: number;
  oldestDueDate: string;
  cents: number;
}

const WITHOUT_CUSTOMER = 'Sin cliente';

function blockOf(sales: readonly DueReceivable[]): ReceivableBlock {
  const groups = new Map<string, Group>();
  for (const sale of sales) {
    const key = sale.customerId ?? '';
    const group = groups.get(key);
    if (group) {
      group.sales += 1;
      group.cents += cents(sale.balance);
      if (sale.dueDate < group.oldestDueDate) group.oldestDueDate = sale.dueDate;
    } else {
      groups.set(key, { customerName: sale.customerId ? sale.customerName : null, sales: 1, oldestDueDate: sale.dueDate, cents: cents(sale.balance) });
    }
  }
  const lines = [...groups.entries()]
    .sort(
      ([keyA, a], [keyB, b]) =>
        a.oldestDueDate.localeCompare(b.oldestDueDate) ||
        (a.customerName ?? WITHOUT_CUSTOMER).localeCompare(b.customerName ?? WITHOUT_CUSTOMER, 'es') ||
        keyA.localeCompare(keyB),
    )
    .map(([, group]) => ({
      customerName: group.customerName,
      sales: group.sales,
      oldestDueDate: group.oldestDueDate,
      balance: group.cents / 100,
    }));
  return {
    total: lines.reduce((sum, line) => sum + cents(line.balance), 0) / 100,
    customers: lines.length,
    sales: sales.length,
    lines: lines.slice(0, RECEIVABLE_BLOCK_LIMIT),
    more: Math.max(lines.length - RECEIVABLE_BLOCK_LIMIT, 0),
  };
}

export function receivablesDue(sales: readonly DueReceivable[], now: Date = new Date()): ReceivablesDue {
  const window = upcomingWindow(now);
  const owing = sales.filter((sale) => cents(sale.balance) > 0);
  return {
    overdue: blockOf(owing.filter((sale) => sale.dueDate < window.from)),
    upcoming: { ...window, ...blockOf(owing.filter((sale) => sale.dueDate >= window.from && sale.dueDate <= window.to)) },
  };
}

export interface ReceivableTriggers {
  dueYesterday: boolean;
  recentOverdue: boolean;
  any: boolean;
}

export function receivableTriggers(sales: readonly DueReceivable[], now: Date = new Date()): ReceivableTriggers {
  const { from: today, to } = upcomingWindow(now);
  const owing = sales.filter((sale) => cents(sale.balance) > 0);
  const yesterday = addDaysToBusinessDay(today, -1);
  const oldestCounted = addDaysToBusinessDay(today, -RECEIVABLE_TRIGGER_DAYS);
  return {
    dueYesterday: owing.some((sale) => sale.dueDate === yesterday),
    recentOverdue: owing.some((sale) => sale.dueDate < today && sale.dueDate >= oldestCounted),
    any: owing.some((sale) => sale.dueDate <= to),
  };
}
