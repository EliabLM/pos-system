import type { PaymentType, PrismaClient } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { businessDayStart, type BusinessPeriod } from '../../domain/business-day.js';
import { assertOwner } from '../../domain/owner-only.js';
import {
  dailySales,
  periodOfDay,
  saleWhere,
  salePaymentsByMethod,
  salesByCategory,
  salesBySeller,
  salesPerProduct,
  type SaleScope,
} from './report-queries.js';

/**
 * The five sales reports (#359): detailed, by product, by category, by seller
 * and by payment method. The owner's only, as in the web. The web's actions and
 * the API call these, so both give the same numbers.
 *
 * Amounts are COP rounded to two decimals; percentages, two decimals too.
 * Days are business days of America/Bogota (`YYYY-MM-DD`).
 */
export interface SalesReportFilters {
  /** First business day, `YYYY-MM-DD` (or an instant: its business day). */
  startDate: Date | string;
  /** Last business day, included. */
  endDate: Date | string;
  storeId?: string | undefined;
  customerId?: string | undefined;
  sellerId?: string | undefined;
}

/** The read access the five reports need. */
export type SalesReportDb = Pick<PrismaClient, '$queryRaw' | 'saleItem' | 'salePayment' | 'product' | 'paymentMethod'>;

const round2 = (value: number): number => Number(value.toFixed(2));
const percent = (part: number, whole: number): number => (whole > 0 ? round2((part / whole) * 100) : 0);
const ratio = (total: number, count: number): number => (count > 0 ? round2(total / count) : 0);

function scopeOf(actor: Actor, filters: SalesReportFilters): SaleScope {
  return {
    organizationId: actor.organizationId,
    startDate: filters.startDate,
    endDate: filters.endDate,
    storeId: filters.storeId,
    customerId: filters.customerId,
    sellerId: filters.sellerId,
  };
}

// ---------------------------------------------------------------------------
// Detailed

export interface SalesSummary {
  totalSales: number;
  totalRevenue: number;
  totalCost: number;
  totalProfit: number;
  /** Profit over revenue, in percent. */
  profitMargin: number;
  averageTicket: number;
  totalItems: number;
}

export interface SalesPeriodRow {
  /** First business day of the period, `YYYY-MM-DD`. */
  period: string;
  /** The instant that day starts in Bogotá. */
  date: Date;
  salesCount: number;
  revenue: number;
  cost: number;
  profit: number;
  profitMargin: number;
  itemsSold: number;
}

export interface DetailedSalesReport {
  summary: SalesSummary;
  /** One row per period with sales, oldest first. */
  data: SalesPeriodRow[];
}

/** Totals of the range and one row per day, week, month or year (`period`, by default day). */
export async function getDetailedSalesReport(
  db: SalesReportDb,
  actor: Actor,
  filters: SalesReportFilters & { period?: BusinessPeriod | undefined },
): Promise<DetailedSalesReport> {
  assertOwner(actor);
  const days = await dailySales(db, scopeOf(actor, filters));

  const totals = { sales: 0, revenue: 0, cost: 0, items: 0 };
  const periods = new Map<string, { sales: number; revenue: number; cost: number; items: number }>();
  for (const day of days) {
    totals.sales += day.sales;
    totals.revenue += day.revenue;
    totals.cost += day.cost;
    totals.items += day.items;
    const key = periodOfDay(day.day, filters.period ?? 'day');
    const row = periods.get(key) ?? { sales: 0, revenue: 0, cost: 0, items: 0 };
    periods.set(key, {
      sales: row.sales + day.sales,
      revenue: row.revenue + day.revenue,
      cost: row.cost + day.cost,
      items: row.items + day.items,
    });
  }

  const profit = totals.revenue - totals.cost;
  return {
    summary: {
      totalSales: totals.sales,
      totalRevenue: round2(totals.revenue),
      totalCost: round2(totals.cost),
      totalProfit: round2(profit),
      profitMargin: percent(profit, totals.revenue),
      averageTicket: ratio(totals.revenue, totals.sales),
      totalItems: totals.items,
    },
    data: [...periods.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([period, row]) => ({
        period,
        date: businessDayStart(period),
        salesCount: row.sales,
        revenue: round2(row.revenue),
        cost: round2(row.cost),
        profit: round2(row.revenue - row.cost),
        profitMargin: percent(row.revenue - row.cost, row.revenue),
        itemsSold: row.items,
      })),
  };
}

// ---------------------------------------------------------------------------
// By product

export interface ProductSalesReportRow {
  productId: string;
  productName: string;
  quantity: number;
  revenue: number;
  cost: number;
  profit: number;
  profitMargin: number;
  category: string | null;
  brand: string | null;
  /** Abbreviation of its unit of measure. */
  unitMeasure: string | null;
  volume: number | null;
  alcoholGrade: number | null;
  size: string | null;
  color: string | null;
}

/** Units, revenue, cost and profit of each product sold, the largest revenue first. */
export async function getSalesByProductReport(
  db: SalesReportDb,
  actor: Actor,
  filters: SalesReportFilters,
): Promise<ProductSalesReportRow[]> {
  assertOwner(actor);
  const rows = await salesPerProduct(db, { isDeleted: false, sale: saleWhere(scopeOf(actor, filters)) }, (ids) =>
    db.product.findMany({
      where: { id: { in: ids }, organizationId: actor.organizationId },
      select: {
        id: true,
        name: true,
        costPrice: true,
        volume: true,
        alcoholGrade: true,
        size: true,
        color: true,
        category: { select: { name: true } },
        brand: { select: { name: true } },
        unitMeasure: { select: { abbreviation: true } },
      },
    }),
  );
  return rows
    .map(({ product, quantity, revenue, cost }) => ({
      productId: product.id,
      productName: product.name,
      quantity,
      revenue: round2(revenue),
      cost: round2(cost),
      profit: round2(revenue - cost),
      profitMargin: percent(revenue - cost, revenue),
      category: product.category?.name ?? null,
      brand: product.brand?.name ?? null,
      unitMeasure: product.unitMeasure?.abbreviation ?? null,
      volume: product.volume,
      alcoholGrade: product.alcoholGrade,
      size: product.size,
      color: product.color,
    }))
    .sort((a, b) => b.revenue - a.revenue || a.productName.localeCompare(b.productName, 'es'));
}

// ---------------------------------------------------------------------------
// By category

export const NO_CATEGORY_NAME = 'Sin categoría';

export interface CategorySalesReportRow {
  /** null: the products without a category. */
  categoryId: string | null;
  categoryName: string;
  /** Sales with at least one product of the category. */
  salesCount: number;
  revenue: number;
  cost: number;
  profit: number;
  profitMargin: number;
  /** Share of the revenue of every category, in percent. */
  percentage: number;
}

/** Revenue, cost and profit per product category, the largest revenue first. */
export async function getSalesByCategoryReport(
  db: SalesReportDb,
  actor: Actor,
  filters: SalesReportFilters & { categoryId?: string | undefined },
): Promise<CategorySalesReportRow[]> {
  assertOwner(actor);
  const rows = await salesByCategory(db, scopeOf(actor, filters), filters.categoryId);
  const total = rows.reduce((sum, row) => sum + row.revenue, 0);
  return rows.map((row) => ({
    categoryId: row.categoryId,
    categoryName: row.categoryName ?? NO_CATEGORY_NAME,
    salesCount: row.sales,
    revenue: round2(row.revenue),
    cost: round2(row.cost),
    profit: round2(row.revenue - row.cost),
    profitMargin: percent(row.revenue - row.cost, row.revenue),
    percentage: percent(row.revenue, total),
  }));
}

// ---------------------------------------------------------------------------
// By payment method

export interface PaymentMethodSalesReportRow {
  paymentMethodId: string;
  paymentMethodName: string;
  paymentType: PaymentType;
  /** Payments received with the method. */
  transactionCount: number;
  totalAmount: number;
  averageTicket: number;
  percentage: number;
}

/**
 * What was collected with each payment method, by the business day it was paid
 * (#184), without the Crédito method (#177), the largest amount first.
 */
export async function getSalesByPaymentMethodReport(
  db: SalesReportDb,
  actor: Actor,
  filters: SalesReportFilters & { paymentMethodId?: string | undefined },
): Promise<PaymentMethodSalesReportRow[]> {
  assertOwner(actor);
  return collectedByPaymentMethod(db, scopeOf(actor, filters), filters.paymentMethodId);
}

/**
 * The rows of that report, for a caller that has already authorized the scope:
 * the report (owner only) and the cash card of the dashboard (any member).
 */
export async function collectedByPaymentMethod(
  db: Pick<PrismaClient, 'salePayment' | 'paymentMethod'>,
  scope: SaleScope,
  paymentMethodId?: string,
): Promise<PaymentMethodSalesReportRow[]> {
  const groups = await salePaymentsByMethod(db, scope, paymentMethodId);
  // Deleted methods too: the money they collected still counts.
  const methods = groups.length
    ? await db.paymentMethod.findMany({
        where: { id: { in: groups.map((g) => g.paymentMethodId) }, organizationId: scope.organizationId },
        select: { id: true, name: true, type: true },
      })
    : [];
  const methodById = new Map(methods.map((m) => [m.id, m]));
  const rows = groups.flatMap((group) => {
    const method = methodById.get(group.paymentMethodId);
    return method
      ? [{ method, amount: Number(group._sum.amount ?? 0), count: group._count._all }]
      : [];
  });
  const total = rows.reduce((sum, row) => sum + row.amount, 0);
  return rows
    .map(({ method, amount, count }) => ({
      paymentMethodId: method.id,
      paymentMethodName: method.name,
      paymentType: method.type,
      transactionCount: count,
      totalAmount: round2(amount),
      averageTicket: ratio(amount, count),
      percentage: percent(amount, total),
    }))
    .sort((a, b) => b.totalAmount - a.totalAmount || a.paymentMethodName.localeCompare(b.paymentMethodName, 'es'));
}

// ---------------------------------------------------------------------------
// By seller

export interface SellerSalesReportRow {
  sellerId: string;
  sellerName: string;
  salesCount: number;
  totalRevenue: number;
  averageTicket: number;
  totalItems: number;
}

/** Sales per attributed seller (#75), not per who registered them, the largest revenue first. */
export async function getSalesBySellerReport(
  db: SalesReportDb,
  actor: Actor,
  filters: SalesReportFilters,
): Promise<SellerSalesReportRow[]> {
  assertOwner(actor);
  const rows = await salesBySeller(db, scopeOf(actor, filters));
  return rows.map((row) => ({
    sellerId: row.sellerId,
    sellerName: row.sellerName,
    salesCount: row.sales,
    totalRevenue: round2(row.revenue),
    averageTicket: ratio(row.revenue, row.sales),
    totalItems: row.items,
  }));
}
