import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { businessDayKey } from '../../domain/business-day.js';
import { RuleError } from '../../domain/errors.js';
import {
  accountsReceivableOf,
  dueStateOf,
  matchesReceivableSearch,
  type AccountsReceivableSummary,
  type CustomerReceivable,
  type ReceivableCustomer,
  type ReceivableDebt,
} from '../../domain/receivable-figures.js';
import { loadReceivableOpeningBalances, type ReceivableOpeningBalanceLine } from './customer-opening-balances.js';
import { activeWriteOff, AS_CREDIT, balanceOf, COLLECTED_PAYMENT, NOT_WRITTEN_OFF, saleScope } from './sale-queries.js';

export const RECEIVABLE_STORE_NOT_FOUND_MESSAGE = 'Tienda no encontrada';

const CUSTOMER_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  document: true,
  documentType: true,
  phone: true,
  isActive: true,
} satisfies Prisma.CustomerSelect;

const debtSelect = {
  id: true,
  saleNumber: true,
  status: true,
  saleDate: true,
  dueDate: true,
  total: true,
  store: { select: { id: true, name: true } },
  customer: { select: CUSTOMER_SELECT },
  salePayments: { where: COLLECTED_PAYMENT, select: { amount: true } },
  writeOffs: activeWriteOff,
} satisfies Prisma.SaleSelect;

type Db = Pick<PrismaClient, 'sale' | 'store' | 'customerOpeningBalance'>;

export interface ReceivableSaleLine extends ReceivableDebt {
  saleId: string;
  saleNumber: string;
  saleAt: string;
  store: { id: string; name: string };
  total: number;
  paid: number;
}

export type ReceivableLine = (ReceivableSaleLine & { kind: 'SALE' }) | ReceivableOpeningBalanceLine;

const byDue = (a: ReceivableLine, b: ReceivableLine) =>
  (a.dueDate ?? '9999-12-31').localeCompare(b.dueDate ?? '9999-12-31') ||
  a.date.localeCompare(b.date) ||
  Number(a.kind === 'SALE') - Number(b.kind === 'SALE');

export async function loadReceivableDebts(
  db: Pick<PrismaClient, 'sale' | 'customerOpeningBalance'>,
  scope: { organizationId: string; storeId?: string; customerId?: string | null },
): Promise<ReceivableLine[]> {
  const [sales, openingBalances] = await Promise.all([
    loadReceivableSales(db, scope),
    loadReceivableOpeningBalances(db, scope),
  ]);
  return [...sales.map((sale) => ({ ...sale, kind: 'SALE' as const })), ...openingBalances].sort(byDue);
}

export interface AccountsReceivableFilters {
  storeId?: string | undefined;
  search?: string | undefined;
}

export interface AccountsReceivable {
  store: { id: string; name: string } | null;
  summary: AccountsReceivableSummary;
  customers: CustomerReceivable[];
}

export async function scopedReceivableStore(db: Db, actor: Actor, storeId: string | undefined) {
  const scope = saleScope(actor, storeId);
  if (!scope.storeId) return { scope, store: null };
  const store = /^[0-9a-f-]{36}$/i.test(scope.storeId)
    ? await db.store.findFirst({
        where: { id: scope.storeId, organizationId: actor.organizationId, isDeleted: false },
        select: { id: true, name: true },
      })
    : null;
  if (!store) throw new RuleError('NOT_FOUND', RECEIVABLE_STORE_NOT_FOUND_MESSAGE);
  return { scope, store };
}

export async function loadReceivableSales(
  db: Pick<PrismaClient, 'sale'>,
  scope: { organizationId: string; storeId?: string; customerId?: string | null },
): Promise<ReceivableSaleLine[]> {
  const sales = await db.sale.findMany({
    where: { ...scope, isDeleted: false, status: { in: AS_CREDIT }, total: { gt: 0 }, ...NOT_WRITTEN_OFF },
    select: debtSelect,
    orderBy: [{ dueDate: { sort: 'asc', nulls: 'last' } }, { saleDate: 'asc' }, { id: 'asc' }],
  });
  return sales.flatMap((sale) => {
    const { paid, balance } = balanceOf(sale);
    if (!balance.greaterThan(0)) return [];
    const customer: ReceivableCustomer | null = sale.customer;
    return [
      {
        saleId: sale.id,
        saleNumber: sale.saleNumber,
        saleAt: sale.saleDate.toISOString(),
        store: sale.store,
        customer,
        total: sale.total.toNumber(),
        paid: paid.toNumber(),
        balance: balance.toNumber(),
        dueDate: sale.dueDate ? businessDayKey(sale.dueDate) : null,
        date: businessDayKey(sale.saleDate),
      },
    ];
  });
}

export async function loadDueReceivables(
  db: Pick<PrismaClient, 'sale' | 'customerOpeningBalance'>,
  organizationId: string,
  now: Date = new Date(),
): Promise<ReceivableLine[]> {
  const debts = await loadReceivableDebts(db, { organizationId });
  return debts.filter((debt) => {
    const state = dueStateOf(debt.dueDate, now);
    return state === 'OVERDUE' || state === 'UPCOMING';
  });
}

export async function getAccountsReceivable(
  db: Db,
  actor: Actor,
  filters: AccountsReceivableFilters = {},
  now: Date = new Date(),
): Promise<AccountsReceivable> {
  const { scope, store } = await scopedReceivableStore(db, actor, filters.storeId);
  const debts = await loadReceivableDebts(db, scope);
  const { summary, customers } = accountsReceivableOf(debts, now);
  const search = filters.search?.trim() ?? '';
  return {
    store,
    summary,
    customers: search ? customers.filter((row) => matchesReceivableSearch(row.customer, search)) : customers,
  };
}

export interface ReceivableExportRow {
  kind: 'SALE' | 'OPENING_BALANCE';
  customer: ReceivableCustomer | null;
  number: string | null;
  store: { id: string; name: string };
  dueDate: string | null;
  total: number;
  paid: number;
  balance: number;
  overdue: number;
}

export interface ReceivableExport {
  summary: AccountsReceivableSummary;
  rows: ReceivableExportRow[];
}

export async function getReceivableExportRows(
  db: Db,
  actor: Actor,
  filters: Pick<AccountsReceivableFilters, 'storeId'> = {},
  now: Date = new Date(),
): Promise<ReceivableExport> {
  const { scope } = await scopedReceivableStore(db, actor, filters.storeId);
  const debts = await loadReceivableDebts(db, scope);
  const { summary, customers } = accountsReceivableOf(debts, now);
  const position = new Map(customers.map((row, index) => [row.customer?.id ?? '', index]));
  const rows = [...debts]
    .sort((a, b) => position.get(a.customer?.id ?? '')! - position.get(b.customer?.id ?? '')!)
    .flatMap((line): ReceivableExportRow[] => {
      if (!(line.balance > 0)) return [];
      return [
        {
          kind: line.kind,
          customer: line.customer,
          number: line.kind === 'SALE' ? line.saleNumber : null,
          store: line.store,
          dueDate: line.dueDate,
          total: line.total,
          paid: line.paid,
          balance: line.balance,
          overdue: dueStateOf(line.dueDate, now) === 'OVERDUE' ? line.balance : 0,
        },
      ];
    });
  return { summary, rows };
}
