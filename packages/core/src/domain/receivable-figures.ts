import { businessDayKey } from './business-day.js';
import { upcomingWindow, type UpcomingWindow } from './payable-figures.js';

export interface ReceivableCustomer {
  id: string;
  firstName: string;
  lastName: string;
  document: string | null;
  documentType: string | null;
  phone: string | null;
  isActive: boolean;
}

export type ReceivableKind = 'SALE' | 'OPENING_BALANCE';

export interface ReceivableDebt {
  kind?: ReceivableKind;
  customer: ReceivableCustomer | null;
  balance: number;
  dueDate: string | null;
  date: string;
}

export interface CustomerReceivable {
  customer: ReceivableCustomer | null;
  balance: number;
  overdue: number;
  salesCount: number;
  openingBalancesCount: number;
  oldestDueDate: string | null;
}

export interface AccountsReceivableSummary {
  total: number;
  overdue: number;
  customers: number;
  overdueCustomers: number;
  withoutCustomer: { balance: number; overdue: number } | null;
  openingBalances: { balance: number; overdue: number; count: number } | null;
  upcoming: UpcomingWindow & { amount: number; count: number };
}

export const WITHOUT_CUSTOMER = 'Sin cliente';

const cents = (amount: number) => Math.round(amount * 100);

interface Entry {
  customer: ReceivableCustomer | null;
  balance: number;
  overdue: number;
  salesCount: number;
  openingBalancesCount: number;
  oldestDueDate: string | null;
}

const nameOf = (customer: ReceivableCustomer | null) => receivableName(customer) ?? WITHOUT_CUSTOMER;

export type DueState = 'OVERDUE' | 'UPCOMING' | 'LATER' | 'UNDATED';

export const isPastDue = (dueDate: string, now: Date = new Date()): boolean => dueDate < businessDayKey(now);

export function dueStateOf(dueDate: string | null, now: Date = new Date()): DueState {
  if (dueDate === null) return 'UNDATED';
  if (isPastDue(dueDate, now)) return 'OVERDUE';
  return dueDate <= upcomingWindow(now).to ? 'UPCOMING' : 'LATER';
}

export const receivableName = (customer: Pick<ReceivableCustomer, 'firstName' | 'lastName'> | null): string | null =>
  customer ? `${customer.firstName} ${customer.lastName}`.trim() : null;

function byDueDate(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a.localeCompare(b);
}

export function accountsReceivableOf(
  debts: ReceivableDebt[],
  now: Date = new Date(),
): { summary: AccountsReceivableSummary; customers: CustomerReceivable[] } {
  const window = upcomingWindow(now);
  const byCustomer = new Map<string, Entry>();
  let upcomingCents = 0;
  let upcomingCount = 0;
  const opening = { balance: 0, overdue: 0, count: 0 };

  for (const debt of debts) {
    const balance = cents(debt.balance);
    if (balance <= 0) continue;
    const state = dueStateOf(debt.dueDate, now);
    const overdue = state === 'OVERDUE';
    if (state === 'UPCOMING') {
      upcomingCents += balance;
      upcomingCount += 1;
    }
    const key = debt.customer?.id ?? '';
    const entry = byCustomer.get(key) ?? {
      customer: debt.customer,
      balance: 0,
      overdue: 0,
      salesCount: 0,
      openingBalancesCount: 0,
      oldestDueDate: null,
    };
    entry.balance += balance;
    if (overdue) entry.overdue += balance;
    if (debt.kind === 'OPENING_BALANCE') {
      entry.openingBalancesCount += 1;
      opening.balance += balance;
      if (overdue) opening.overdue += balance;
      opening.count += 1;
    } else {
      entry.salesCount += 1;
    }
    if (byDueDate(debt.dueDate, entry.oldestDueDate) < 0) entry.oldestDueDate = debt.dueDate;
    byCustomer.set(key, entry);
  }

  const rows = [...byCustomer.values()].sort(
    (a, b) =>
      Number(b.overdue > 0) - Number(a.overdue > 0) ||
      byDueDate(a.oldestDueDate, b.oldestDueDate) ||
      nameOf(a.customer).localeCompare(nameOf(b.customer), 'es') ||
      (a.customer?.id ?? '').localeCompare(b.customer?.id ?? ''),
  );

  const orphan = byCustomer.get('');
  return {
    summary: {
      total: rows.reduce((sum, row) => sum + row.balance, 0) / 100,
      overdue: rows.reduce((sum, row) => sum + row.overdue, 0) / 100,
      customers: rows.length,
      overdueCustomers: rows.filter((row) => row.overdue > 0).length,
      withoutCustomer: orphan ? { balance: orphan.balance / 100, overdue: orphan.overdue / 100 } : null,
      openingBalances:
        opening.count > 0 ? { balance: opening.balance / 100, overdue: opening.overdue / 100, count: opening.count } : null,
      upcoming: { ...window, amount: upcomingCents / 100, count: upcomingCount },
    },
    customers: rows.map((row) => ({
      customer: row.customer,
      balance: row.balance / 100,
      overdue: row.overdue / 100,
      salesCount: row.salesCount,
      openingBalancesCount: row.openingBalancesCount,
      oldestDueDate: row.oldestDueDate,
    })),
  };
}

const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

const digitsOf = (text: string | null) => (text ?? '').replace(/\D/g, '');

export function matchesReceivableSearch(customer: ReceivableCustomer | null, search: string): boolean {
  const text = plain(search);
  if (!text) return true;
  if (plain(nameOf(customer)).includes(text)) return true;
  if (!customer) return false;
  if (customer.document && plain(customer.document).includes(text)) return true;
  const digits = digitsOf(search);
  if (digits.length === 0 || /[a-z]/.test(text)) return false;
  return digitsOf(customer.document).includes(digits) || digitsOf(customer.phone).includes(digits);
}
