import type { PrismaClient } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { businessDayKey, toBusinessDay, type BusinessPeriod } from '../../domain/business-day.js';
import { assertOwner } from '../../domain/owner-only.js';
import { writeOffMovements } from '../../domain/write-off-figures.js';
import {
  dailyExpensesByCategory,
  dailyExpensesByMethod,
  dailyLoanInterest,
  dailyLoanPaymentsByMethod,
  dailyLoansReceivedByMethod,
  dailyPaymentsByMethod,
  dailySupplierPaymentsByMethod,
  dailySales,
  periodOfDay,
  saleWhere,
  salesPerProduct,
  scopeBounds,
  type SaleScope,
} from './report-queries.js';
import { COLLECTED_PAYMENT } from './sale-queries.js';

export interface FinancialReportFilters {
  startDate: Date | string;
  endDate: Date | string;
  storeId?: string | undefined;
}

export type FinancialReportDb = Pick<PrismaClient, '$queryRaw' | 'saleItem' | 'product' | 'receivableWriteOff'>;

const round2 = (value: number): number => Number(value.toFixed(2));
const percentOf = (part: number, whole: number): number => (whole > 0 ? (part / whole) * 100 : 0);

function scopeOf(actor: Actor, filters: FinancialReportFilters): SaleScope {
  return {
    organizationId: actor.organizationId,
    startDate: filters.startDate,
    endDate: filters.endDate,
    storeId: filters.storeId,
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;

function periodFor({ startDate, endDate }: FinancialReportFilters): BusinessPeriod {
  const days = (Date.parse(toBusinessDay(endDate)) - Date.parse(toBusinessDay(startDate))) / DAY_MS;
  if (days <= 7) return 'day';
  if (days <= 60) return 'week';
  if (days <= 365) return 'month';
  return 'year';
}

export interface CashFlowReport {
  summary: {
    cashInflows: number;
    loanInflows: number;
    expenseOutflows: number;
    supplierPaymentOutflows: number;
    loanPaymentOutflows: number;
    cashOutflows: number;
    netCashFlow: number;
    cashByMethod: Array<{ method: string; amount: number }>;
    outflowsByMethod: Array<{ method: string; amount: number }>;
  };
  data: Array<{
    period: string;
    inflows: number;
    outflows: number;
    expenseOutflows: number;
    supplierPaymentOutflows: number;
    loanInflows: number;
    loanPaymentOutflows: number;
    net: number;
  }>;
}

export async function getCashFlowReport(
  db: FinancialReportDb,
  actor: Actor,
  filters: FinancialReportFilters,
): Promise<CashFlowReport> {
  assertOwner(actor);
  const period = periodFor(filters);
  const scope = scopeOf(actor, filters);
  const [rows, expenses, supplierPayments, loansReceived, loanPayments] = await Promise.all([
    dailyPaymentsByMethod(db, scope),
    dailyExpensesByMethod(db, scope),
    filters.storeId ? Promise.resolve([]) : dailySupplierPaymentsByMethod(db, scope),
    filters.storeId ? Promise.resolve([]) : dailyLoansReceivedByMethod(db, scope),
    filters.storeId ? Promise.resolve([]) : dailyLoanPaymentsByMethod(db, scope),
  ]);

  let inflows = 0;
  let expenseTotal = 0;
  let supplierTotal = 0;
  let loanInflowTotal = 0;
  let loanPaymentTotal = 0;
  const inflowMethods = new Map<string, number>();
  const outflowMethods = new Map<string, number>();
  const periods = new Map<string, { inflows: number; expenses: number; supplierPayments: number; loansReceived: number; loanPayments: number }>();
  const rowOf = (day: string) => {
    const key = periodOfDay(day, period);
    const row = periods.get(key) ?? { inflows: 0, expenses: 0, supplierPayments: 0, loansReceived: 0, loanPayments: 0 };
    periods.set(key, row);
    return row;
  };
  for (const row of rows) {
    inflows += row.amount;
    inflowMethods.set(row.method, (inflowMethods.get(row.method) ?? 0) + row.amount);
    rowOf(row.day).inflows += row.amount;
  }
  for (const expense of expenses) {
    expenseTotal += expense.amount;
    outflowMethods.set(expense.method, (outflowMethods.get(expense.method) ?? 0) + expense.amount);
    rowOf(expense.day).expenses += expense.amount;
  }
  for (const payment of supplierPayments) {
    supplierTotal += payment.amount;
    outflowMethods.set(payment.method, (outflowMethods.get(payment.method) ?? 0) + payment.amount);
    rowOf(payment.day).supplierPayments += payment.amount;
  }
  for (const loan of loansReceived) {
    loanInflowTotal += loan.amount;
    inflowMethods.set(loan.method, (inflowMethods.get(loan.method) ?? 0) + loan.amount);
    const row = rowOf(loan.day);
    row.inflows += loan.amount;
    row.loansReceived += loan.amount;
  }
  for (const payment of loanPayments) {
    loanPaymentTotal += payment.amount;
    outflowMethods.set(payment.method, (outflowMethods.get(payment.method) ?? 0) + payment.amount);
    rowOf(payment.day).loanPayments += payment.amount;
  }
  inflows += loanInflowTotal;
  const outflows = expenseTotal + supplierTotal + loanPaymentTotal;
  const byMethod = (methods: Map<string, number>) =>
    [...methods.entries()]
      .map(([method, amount]) => ({ method, amount: round2(amount) }))
      .sort((a, b) => b.amount - a.amount || a.method.localeCompare(b.method, 'es'));

  return {
    summary: {
      cashInflows: round2(inflows),
      loanInflows: round2(loanInflowTotal),
      expenseOutflows: round2(expenseTotal),
      supplierPaymentOutflows: round2(supplierTotal),
      loanPaymentOutflows: round2(loanPaymentTotal),
      cashOutflows: round2(outflows),
      netCashFlow: round2(inflows - outflows),
      cashByMethod: byMethod(inflowMethods),
      outflowsByMethod: byMethod(outflowMethods),
    },
    data: [...periods.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, row]) => ({
        period: key,
        inflows: round2(row.inflows),
        outflows: round2(row.expenses + row.supplierPayments + row.loanPayments),
        expenseOutflows: round2(row.expenses),
        supplierPaymentOutflows: round2(row.supplierPayments),
        loanInflows: round2(row.loansReceived),
        loanPaymentOutflows: round2(row.loanPayments),
        net: round2(row.inflows - row.expenses - row.supplierPayments - row.loanPayments),
      })),
  };
}

export interface ExpenseCategoryTotal {
  categoryId: string;
  categoryName: string;
  amount: number;
}

export interface ProfitLossReport {
  summary: {
    totalRevenue: number;
    costOfGoodsSold: number;
    grossProfit: number;
    grossMargin: number;
    operatingExpenses: number;
    expensesByCategory: ExpenseCategoryTotal[];
    loanInterest: number;
    writtenOff: number;
    recovered: number;
    lostBalances: number;
    netProfit: number;
    netMargin: number;
  };
  data: Array<{
    period: string;
    revenue: number;
    cogs: number;
    grossProfit: number;
    operatingExpenses: number;
    loanInterest: number;
    lostBalances: number;
    netProfit: number;
  }>;
}

interface DailyLostBalanceRow {
  day: string;
  writtenOff: number;
  recovered: number;
}

async function dailyLostBalances(db: Pick<PrismaClient, 'receivableWriteOff'>, scope: SaleScope): Promise<DailyLostBalanceRow[]> {
  const { gte, lt } = scopeBounds(scope);
  const marks = await db.receivableWriteOff.findMany({
    where: {
      organizationId: scope.organizationId,
      markedAt: { lt },
      OR: [{ undoneAt: null }, { undoneAt: { gte } }],
      sale: {
        isDeleted: false,
        status: { not: 'CANCELLED' },
        ...(scope.storeId ? { storeId: scope.storeId } : {}),
      },
    },
    select: {
      markedAt: true,
      undoneAt: true,
      sale: { select: { total: true, salePayments: { where: COLLECTED_PAYMENT, select: { amount: true, createdAt: true } } } },
    },
  });
  const days = new Map<string, DailyLostBalanceRow>();
  for (const mark of marks) {
    if (!mark.sale) continue;
    const payments = mark.sale.salePayments.map((payment) => ({ amount: payment.amount.toNumber(), createdAt: payment.createdAt }));
    for (const movement of writeOffMovements(mark.sale.total.toNumber(), mark, payments)) {
      if (movement.at < gte || movement.at >= lt) continue;
      const day = businessDayKey(movement.at);
      const row = days.get(day) ?? { day, writtenOff: 0, recovered: 0 };
      row.writtenOff += movement.writtenOff;
      row.recovered += movement.recovered;
      days.set(day, row);
    }
  }
  return [...days.values()];
}

export async function getProfitLossReport(
  db: FinancialReportDb,
  actor: Actor,
  filters: FinancialReportFilters,
): Promise<ProfitLossReport> {
  assertOwner(actor);
  const period = periodFor(filters);
  const scope = scopeOf(actor, filters);
  const [days, expenses, charges, lostBalances] = await Promise.all([
    dailySales(db, scope),
    dailyExpensesByCategory(db, scope),
    filters.storeId ? Promise.resolve([]) : dailyLoanInterest(db, scope),
    dailyLostBalances(db, scope),
  ]);

  let revenue = 0;
  let cogs = 0;
  let spent = 0;
  let interest = 0;
  let writtenOff = 0;
  let recovered = 0;
  const periods = new Map<string, { revenue: number; cogs: number; expenses: number; interest: number; lostBalances: number }>();
  const rowOf = (day: string) => {
    const key = periodOfDay(day, period);
    const row = periods.get(key) ?? { revenue: 0, cogs: 0, expenses: 0, interest: 0, lostBalances: 0 };
    periods.set(key, row);
    return row;
  };
  for (const day of days) {
    revenue += day.revenue;
    cogs += day.cost;
    const row = rowOf(day.day);
    row.revenue += day.revenue;
    row.cogs += day.cost;
  }
  const categories = new Map<string, ExpenseCategoryTotal>();
  for (const expense of expenses) {
    spent += expense.amount;
    rowOf(expense.day).expenses += expense.amount;
    const category = categories.get(expense.categoryId) ?? {
      categoryId: expense.categoryId,
      categoryName: expense.categoryName,
      amount: 0,
    };
    category.amount += expense.amount;
    categories.set(expense.categoryId, category);
  }

  for (const charge of charges) {
    interest += charge.amount;
    rowOf(charge.day).interest += charge.amount;
  }

  for (const day of lostBalances) {
    writtenOff += day.writtenOff;
    recovered += day.recovered;
    rowOf(day.day).lostBalances += day.recovered - day.writtenOff;
  }

  const profit = revenue - cogs;
  const lost = recovered - writtenOff;
  const net = profit - spent - interest + lost;
  return {
    summary: {
      totalRevenue: round2(revenue),
      costOfGoodsSold: round2(cogs),
      grossProfit: round2(profit),
      grossMargin: round2(percentOf(profit, revenue)),
      operatingExpenses: round2(spent),
      expensesByCategory: [...categories.values()]
        .map((category) => ({ ...category, amount: round2(category.amount) }))
        .sort((a, b) => b.amount - a.amount || a.categoryName.localeCompare(b.categoryName, 'es')),
      loanInterest: round2(interest),
      writtenOff: round2(writtenOff),
      recovered: round2(recovered),
      lostBalances: round2(lost),
      netProfit: round2(net),
      netMargin: round2(percentOf(net, revenue)),
    },
    data: [...periods.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, row]) => ({
        period: key,
        revenue: round2(row.revenue),
        cogs: round2(row.cogs),
        grossProfit: round2(row.revenue - row.cogs),
        operatingExpenses: round2(row.expenses),
        loanInterest: round2(row.interest),
        lostBalances: round2(row.lostBalances),
        netProfit: round2(row.revenue - row.cogs - row.expenses - row.interest + row.lostBalances),
      })),
  };
}

export const NO_CATEGORY_LABEL = 'Sin Categoría';

interface Profitability {
  revenue: number;
  cost: number;
  profit: number;
  margin: number;
}

export interface ProfitabilityReport {
  byProduct: Array<Profitability & { productId: string; productName: string; units: number }>;
  byCategory: Array<Profitability & { categoryId: string | null; categoryName: string }>;
  summary: {
    averageMargin: number;
    topMarginProduct: string | null;
    topRevenueProduct: string | null;
  };
}

const profitability = (revenue: number, cost: number): Profitability => ({
  revenue: round2(revenue),
  cost: round2(cost),
  profit: round2(revenue - cost),
  margin: round2(percentOf(revenue - cost, revenue)),
});

export async function getProfitabilityReport(
  db: FinancialReportDb,
  actor: Actor,
  filters: FinancialReportFilters,
): Promise<ProfitabilityReport> {
  assertOwner(actor);
  const rows = await salesPerProduct(db, { isDeleted: false, sale: saleWhere(scopeOf(actor, filters)) }, (ids) =>
    db.product.findMany({
      where: { id: { in: ids }, organizationId: actor.organizationId },
      select: { id: true, name: true, categoryId: true, category: { select: { name: true } } },
    }),
  );

  const categories = new Map<string | null, { name: string; revenue: number; cost: number }>();
  for (const { product, revenue, cost } of rows) {
    const category = categories.get(product.categoryId) ?? {
      name: product.category?.name ?? NO_CATEGORY_LABEL,
      revenue: 0,
      cost: 0,
    };
    categories.set(product.categoryId, {
      name: category.name,
      revenue: category.revenue + revenue,
      cost: category.cost + cost,
    });
  }

  const byProduct = rows
    .map(({ product, quantity, revenue, cost }) => ({
      productId: product.id,
      productName: product.name,
      ...profitability(revenue, cost),
      units: quantity,
    }))
    .sort((a, b) => b.margin - a.margin || a.productName.localeCompare(b.productName, 'es'));
  const byCategory = [...categories.entries()]
    .map(([categoryId, { name, revenue, cost }]) => ({ categoryId, categoryName: name, ...profitability(revenue, cost) }))
    .sort((a, b) => b.revenue - a.revenue || a.categoryName.localeCompare(b.categoryName, 'es'));
  const [topRevenue] = [...byProduct].sort((a, b) => b.revenue - a.revenue);

  return {
    byProduct,
    byCategory,
    summary: {
      averageMargin: byProduct.length
        ? round2(byProduct.reduce((sum, row) => sum + row.margin, 0) / byProduct.length)
        : 0,
      topMarginProduct: byProduct[0]?.productName ?? null,
      topRevenueProduct: topRevenue?.productName ?? null,
    },
  };
}
