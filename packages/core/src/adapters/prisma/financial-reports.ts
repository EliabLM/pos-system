import type { PrismaClient } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { toBusinessDay, type BusinessPeriod } from '../../domain/business-day.js';
import { assertOwner } from '../../domain/owner-only.js';
import {
  dailyPaymentsByMethod,
  dailySales,
  periodOfDay,
  saleWhere,
  salesPerProduct,
  type SaleScope,
} from './report-queries.js';

/**
 * The three financial reports (#360): cash flow, profit and loss, and
 * profitability. The owner's only, as in the web. The web's actions and the API
 * call these, so both give the same numbers.
 *
 * Amounts are COP rounded to two decimals; percentages, two decimals too.
 * Days are business days of America/Bogota (`YYYY-MM-DD`).
 */
export interface FinancialReportFilters {
  /** First business day, `YYYY-MM-DD` (or an instant: its business day). */
  startDate: Date | string;
  /** Last business day, included. */
  endDate: Date | string;
  storeId?: string | undefined;
}

/** The read access the three reports need. */
export type FinancialReportDb = Pick<PrismaClient, '$queryRaw' | 'saleItem' | 'product'>;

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

/**
 * How the rows are grouped, by the length of the range: up to 8 days by day, up
 * to 61 by week, up to 366 by month and by year beyond.
 */
function periodFor({ startDate, endDate }: FinancialReportFilters): BusinessPeriod {
  const days = (Date.parse(toBusinessDay(endDate)) - Date.parse(toBusinessDay(startDate))) / DAY_MS;
  if (days <= 7) return 'day';
  if (days <= 60) return 'week';
  if (days <= 365) return 'month';
  return 'year';
}

// ---------------------------------------------------------------------------
// Cash flow

export interface CashFlowReport {
  summary: {
    cashInflows: number;
    /** Nothing is recorded as an outflow yet: always 0. */
    cashOutflows: number;
    netCashFlow: number;
    /** Collected with each payment method, the largest amount first. */
    cashByMethod: Array<{ method: string; amount: number }>;
  };
  /** One row per period with payments, oldest first. */
  data: Array<{
    /** First business day of the period, `YYYY-MM-DD`. */
    period: string;
    inflows: number;
    outflows: number;
    net: number;
  }>;
}

/**
 * Money collected in the range, by the business day it was paid (#184), without
 * the Crédito method (#177): in total, per method and per period.
 */
export async function getCashFlowReport(
  db: FinancialReportDb,
  actor: Actor,
  filters: FinancialReportFilters,
): Promise<CashFlowReport> {
  assertOwner(actor);
  const period = periodFor(filters);
  const rows = await dailyPaymentsByMethod(db, scopeOf(actor, filters));

  let inflows = 0;
  const methods = new Map<string, number>();
  const periods = new Map<string, number>();
  for (const row of rows) {
    inflows += row.amount;
    methods.set(row.method, (methods.get(row.method) ?? 0) + row.amount);
    const key = periodOfDay(row.day, period);
    periods.set(key, (periods.get(key) ?? 0) + row.amount);
  }

  return {
    summary: {
      cashInflows: round2(inflows),
      cashOutflows: 0,
      netCashFlow: round2(inflows),
      cashByMethod: [...methods.entries()]
        .map(([method, amount]) => ({ method, amount: round2(amount) }))
        .sort((a, b) => b.amount - a.amount || a.method.localeCompare(b.method, 'es')),
    },
    data: [...periods.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, amount]) => ({ period: key, inflows: round2(amount), outflows: 0, net: round2(amount) })),
  };
}

// ---------------------------------------------------------------------------
// Profit and loss

export interface ProfitLossReport {
  summary: {
    totalRevenue: number;
    /** Units sold × each product's current cost price. */
    costOfGoodsSold: number;
    grossProfit: number;
    grossMargin: number;
    /** Not recorded yet: always 0, so net profit is gross profit. */
    operatingExpenses: number;
    netProfit: number;
    netMargin: number;
  };
  /** One row per period with sales, oldest first. */
  data: Array<{
    /** First business day of the period, `YYYY-MM-DD`. */
    period: string;
    revenue: number;
    cogs: number;
    grossProfit: number;
    netProfit: number;
  }>;
}

/** Revenue, cost of what was sold and profit of the range, in total and per period. */
export async function getProfitLossReport(
  db: FinancialReportDb,
  actor: Actor,
  filters: FinancialReportFilters,
): Promise<ProfitLossReport> {
  assertOwner(actor);
  const period = periodFor(filters);
  const days = await dailySales(db, scopeOf(actor, filters));

  let revenue = 0;
  let cogs = 0;
  const periods = new Map<string, { revenue: number; cogs: number }>();
  for (const day of days) {
    revenue += day.revenue;
    cogs += day.cost;
    const key = periodOfDay(day.day, period);
    const row = periods.get(key) ?? { revenue: 0, cogs: 0 };
    periods.set(key, { revenue: row.revenue + day.revenue, cogs: row.cogs + day.cost });
  }

  const profit = revenue - cogs;
  const margin = round2(percentOf(profit, revenue));
  return {
    summary: {
      totalRevenue: round2(revenue),
      costOfGoodsSold: round2(cogs),
      grossProfit: round2(profit),
      grossMargin: margin,
      operatingExpenses: 0,
      netProfit: round2(profit),
      netMargin: margin,
    },
    data: [...periods.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, row]) => ({
        period: key,
        revenue: round2(row.revenue),
        cogs: round2(row.cogs),
        grossProfit: round2(row.revenue - row.cogs),
        netProfit: round2(row.revenue - row.cogs),
      })),
  };
}

// ---------------------------------------------------------------------------
// Profitability

export const NO_CATEGORY_LABEL = 'Sin Categoría';

interface Profitability {
  revenue: number;
  cost: number;
  profit: number;
  /** Profit over revenue, in percent. */
  margin: number;
}

export interface ProfitabilityReport {
  /** Products sold, the largest margin first. */
  byProduct: Array<Profitability & { productId: string; productName: string; units: number }>;
  /** Their categories, the largest revenue first. `categoryId` null: no category. */
  byCategory: Array<Profitability & { categoryId: string | null; categoryName: string }>;
  summary: {
    /** The mean of the products' margins. */
    averageMargin: number;
    /** null: nothing was sold. */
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

/** Revenue, cost (at today's cost price) and margin of what was sold, per product and per category. */
export async function getProfitabilityReport(
  db: FinancialReportDb,
  actor: Actor,
  filters: FinancialReportFilters,
): Promise<ProfitabilityReport> {
  assertOwner(actor);
  const rows = await salesPerProduct(db, { isDeleted: false, sale: saleWhere(scopeOf(actor, filters)) }, (ids) =>
    db.product.findMany({
      where: { id: { in: ids }, organizationId: actor.organizationId },
      select: { id: true, name: true, costPrice: true, categoryId: true, category: { select: { name: true } } },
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
