import type { PaymentType, PrismaClient } from '../../generated/prisma/client.js';
import { ActorError, type Actor } from '../../domain/actor.js';
import {
  addDaysToBusinessDay,
  businessDayBounds,
  businessDayKey,
  businessDayStart,
  isBusinessDay,
  toBusinessDay,
} from '../../domain/business-day.js';
import { NO_ASSIGNED_STORE_MESSAGE } from '../../domain/errors.js';
import { salesTotals, salesTotalsByBucket, topProductsByRevenue, unitsSoldByProduct } from './report-queries.js';
import { collectedByPaymentMethod } from './sales-reports.js';

/**
 * The dashboard (#362): what the web shows on its first screen. Any member reads
 * it; the web's actions and the API call these, so both give the same numbers.
 *
 * "Today" is the business day of America/Bogota. Amounts are COP rounded to two
 * decimals; percentages, two decimals too.
 */
export interface DashboardFilters {
  /** The owner's choice (all stores without it). An ADMIN always gets its own. */
  storeId?: string | null | undefined;
}

export type DashboardDb = Pick<PrismaClient, '$queryRaw' | 'sale' | 'saleItem' | 'salePayment' | 'product' | 'paymentMethod'>;

const round2 = (value: number): number => Number(value.toFixed(2));

/**
 * The store a member sees: an ADMIN only its assigned one, whatever is asked
 * (403 without one); the OWNER the one it asks for, or all of them. Always
 * inside its organization, which every query filters too.
 */
export function dashboardStore(actor: Actor, requested?: string | null): string | undefined {
  if (actor.role !== 'ADMIN') return requested ?? undefined;
  if (!actor.storeId) throw new ActorError('FORBIDDEN', NO_ASSIGNED_STORE_MESSAGE);
  return actor.storeId;
}

// ---------------------------------------------------------------------------
// Indicators: today against yesterday

export interface DayIndicators {
  revenue: number;
  salesCount: number;
  averageTicket: number;
}

export interface DashboardKpis {
  /** Today, `YYYY-MM-DD`. */
  date: string;
  today: DayIndicators;
  yesterday: DayIndicators;
  /** Change of each indicator against yesterday, in percent. */
  change: DayIndicators;
}

/** From nothing to something counts as +100 %. */
const changeFrom = (before: number, now: number): number => {
  if (before === 0) return now > 0 ? 100 : 0;
  return round2(((now - before) / before) * 100);
};

export async function getDashboardKpis(db: DashboardDb, actor: Actor, filters: DashboardFilters = {}): Promise<DashboardKpis> {
  const storeId = dashboardStore(actor, filters.storeId);
  const date = businessDayKey(new Date());
  const yesterdayDate = addDaysToBusinessDay(date, -1);
  const totalsOf = (day: string) =>
    salesTotals(db, { organizationId: actor.organizationId, storeId, startDate: day, endDate: day });
  const [today, yesterday] = await Promise.all([totalsOf(date), totalsOf(yesterdayDate)]);

  const indicators = (totals: typeof today): DayIndicators => ({
    revenue: round2(totals.revenue),
    salesCount: totals.sales,
    averageTicket: round2(totals.average),
  });
  return {
    date,
    today: indicators(today),
    yesterday: indicators(yesterday),
    change: {
      revenue: changeFrom(yesterday.revenue, today.revenue),
      salesCount: changeFrom(yesterday.sales, today.sales),
      averageTicket: changeFrom(yesterday.average, today.average),
    },
  };
}

// ---------------------------------------------------------------------------
// Sales by period (the chart)

export type SalesChartPeriod = 'day' | 'week' | 'month' | 'year';

export interface SalesBucket {
  /** `YYYY-MM-DD HH:00` (day), `YYYY-MM-DD` (week and month) or `YYYY-MM-01` (year), business time. */
  period: string;
  revenue: number;
  salesCount: number;
  averageTicket: number;
}

const HOUR_MS = 60 * 60 * 1000;
const BUCKET_OF_PERIOD = { day: 'hour', week: 'day', month: 'day', year: 'month' } as const;
const DAYS_BACK = { week: 7, month: 30 } as const;
const MONTHS_BACK = 12;

/** `YYYY-MM-DD HH:00` of an instant in business time (UTC-5 all year). */
const hourKey = (instant: Date): string =>
  `${businessDayKey(instant)} ${new Date(instant.getTime() - 5 * HOUR_MS).toISOString().slice(11, 13)}:00`;

/**
 * The instant the chart ends at: now, or `reference`. A `YYYY-MM-DD` reference
 * is that business day, whole unless it is today.
 */
function chartRange(reference: Date | string | undefined, now: Date) {
  if (typeof reference === 'string' && isBusinessDay(reference) && reference !== businessDayKey(now)) {
    const { gte, lt } = businessDayBounds(reference);
    const end = new Date(lt.getTime() - 1);
    return { day: reference, end, hoursFrom: gte };
  }
  const end = reference === undefined || (typeof reference === 'string' && isBusinessDay(reference)) ? now : new Date(reference);
  return { day: businessDayKey(end), end, hoursFrom: new Date(end.getTime() - 24 * HOUR_MS) };
}

/**
 * Sales grouped for the chart, one row per bucket (with zeros), oldest first:
 * `day`, the last 24 hours by hour; `week` and `month`, today and the 7 or 30
 * days before by day; `year`, this month and the 12 before by month.
 */
export async function getDashboardSalesByPeriod(
  db: DashboardDb,
  actor: Actor,
  filters: DashboardFilters & { period: SalesChartPeriod; referenceDate?: Date | string | undefined },
): Promise<SalesBucket[]> {
  const storeId = dashboardStore(actor, filters.storeId);
  const { period } = filters;
  const { day, end, hoursFrom } = chartRange(filters.referenceDate, new Date());

  const keys: string[] = [];
  let gte: Date;
  let lte = new Date(businessDayBounds(day).lt.getTime() - 1);
  if (period === 'day') {
    gte = hoursFrom;
    lte = end;
    for (let t = gte.getTime(); t <= lte.getTime(); t += HOUR_MS) keys.push(hourKey(new Date(t)));
  } else if (period === 'year') {
    const [year, month] = day.split('-').map(Number) as [number, number];
    for (let back = MONTHS_BACK; back >= 0; back--) {
      keys.push(new Date(Date.UTC(year, month - 1 - back, 1)).toISOString().slice(0, 10));
    }
    gte = businessDayStart(keys[0] as string);
  } else {
    for (let back = DAYS_BACK[period]; back >= 0; back--) keys.push(addDaysToBusinessDay(day, -back));
    gte = businessDayStart(keys[0] as string);
  }

  const buckets = await salesTotalsByBucket(
    db,
    { organizationId: actor.organizationId, storeId },
    { gte, lte },
    BUCKET_OF_PERIOD[period],
  );
  const totals = new Map(buckets.map((bucket) => [bucket.key, bucket]));
  return keys.map((key) => {
    const revenue = totals.get(key)?.total ?? 0;
    const salesCount = totals.get(key)?.sales ?? 0;
    return {
      period: key,
      revenue: round2(revenue),
      salesCount,
      averageTicket: salesCount > 0 ? round2(revenue / salesCount) : 0,
    };
  });
}

// ---------------------------------------------------------------------------
// Best-selling products

export type TopProductsPeriod = 'today' | 'week' | 'month' | 'year';

export interface DashboardTopProduct {
  productId: string;
  productName: string;
  /** What the product stores: each entry turns it into a URL. */
  productImage: string | null;
  quantitySold: number;
  totalRevenue: number;
  numberOfSales: number;
  /** Share of everything sold in the period, in percent. */
  percentageOfTotal: number;
  categoryName: string | null;
  brandName: string | null;
  currentStock: number;
}

const TOP_DAYS_BACK = { today: 0, week: 7, month: 30, year: 365 } as const;

/** The products with the most revenue from `period` ago until today. No cost nor margin: an ADMIN reads it (#126). */
export async function getDashboardTopProducts(
  db: DashboardDb,
  actor: Actor,
  filters: DashboardFilters & { period: TopProductsPeriod; limit: number },
): Promise<DashboardTopProduct[]> {
  const storeId = dashboardStore(actor, filters.storeId);
  const today = businessDayKey(new Date());
  const { rows, totalRevenue } = await topProductsByRevenue(
    db,
    {
      organizationId: actor.organizationId,
      storeId,
      startDate: addDaysToBusinessDay(today, -TOP_DAYS_BACK[filters.period]),
      endDate: today,
    },
    filters.limit,
  );
  if (rows.length === 0) return [];

  const products = await db.product.findMany({
    where: { id: { in: rows.map((row) => row.productId) }, organizationId: actor.organizationId },
    select: {
      id: true,
      name: true,
      image: true,
      currentStock: true,
      category: { select: { name: true } },
      brand: { select: { name: true } },
    },
  });
  const productById = new Map(products.map((product) => [product.id, product]));
  return rows.flatMap((row) => {
    const product = productById.get(row.productId);
    if (!product) return [];
    return [
      {
        productId: row.productId,
        productName: product.name,
        productImage: product.image,
        quantitySold: row.quantity,
        totalRevenue: round2(row.revenue),
        numberOfSales: row.sales,
        percentageOfTotal: totalRevenue > 0 ? round2((row.revenue / totalRevenue) * 100) : 0,
        categoryName: product.category?.name ?? null,
        brandName: product.brand?.name ?? null,
        currentStock: product.currentStock,
      },
    ];
  });
}

// ---------------------------------------------------------------------------
// Cash by payment method

export interface DashboardCashStatusRow {
  paymentMethodId: string;
  paymentMethodName: string;
  paymentType: PaymentType;
  totalAmount: number;
  transactionCount: number;
  /** Share of everything collected that day, in percent. */
  percentageOfTotal: number;
  averageTransactionAmount: number;
}

/**
 * What was collected with each payment method on a business day (today without
 * `date`): the same rows as the sales report by payment method (#200).
 */
export async function getDashboardCashStatus(
  db: DashboardDb,
  actor: Actor,
  filters: DashboardFilters & { date?: Date | string | undefined } = {},
): Promise<{ date: string; rows: DashboardCashStatusRow[] }> {
  const storeId = dashboardStore(actor, filters.storeId);
  const date = toBusinessDay(filters.date ?? new Date());
  const rows = await collectedByPaymentMethod(db, {
    organizationId: actor.organizationId,
    storeId,
    startDate: date,
    endDate: date,
  });
  return {
    date,
    rows: rows.map(({ percentage, averageTicket, ...row }) => ({
      ...row,
      percentageOfTotal: percentage,
      averageTransactionAmount: averageTicket,
    })),
  };
}

// ---------------------------------------------------------------------------
// Stock alerts

export type StockAlertSeverity = 'critical' | 'warning' | 'info';

export interface DashboardStockAlert {
  productId: string;
  productName: string;
  productImage: string | null;
  currentStock: number;
  minStock: number;
  /** `currentStock - minStock`: zero or negative. */
  stockDifference: number;
  /** Stock over the minimum, in percent (0 when the minimum is 0). */
  percentageRemaining: number;
  severity: StockAlertSeverity;
  /** Units sold a day over the last 30 days. */
  dailySalesAverage: number;
  /** At that pace; null when it did not sell. */
  daysUntilStockout: number | null;
  categoryName: string | null;
  brandName: string | null;
  sku: string | null;
  barcode: string | null;
}

export const MAX_STOCK_ALERTS = 50;
const AVERAGE_DAYS = 30;
const SEVERITY_ORDER: Record<StockAlertSeverity, number> = { critical: 0, warning: 1, info: 2 };

/** Critical: out of stock or under 20 % of its minimum. Warning: under 50 %. */
function severityOf(currentStock: number, minStock: number): StockAlertSeverity {
  if (currentStock === 0) return 'critical';
  if (minStock === 0) return 'info';
  const percentage = (currentStock / minStock) * 100;
  if (percentage < 20) return 'critical';
  return percentage < 50 ? 'warning' : 'info';
}

/**
 * The active products at their minimum stock or under it, the most urgent first
 * (severity, then fewer units), at most `MAX_STOCK_ALERTS`. Stock belongs to the
 * organization; the sales average, to the store the actor sees.
 */
export async function getDashboardStockAlerts(
  db: DashboardDb,
  actor: Actor,
  filters: DashboardFilters = {},
): Promise<DashboardStockAlert[]> {
  const storeId = dashboardStore(actor, filters.storeId);
  const low = await db.product.findMany({
    where: {
      organizationId: actor.organizationId,
      isDeleted: false,
      isActive: true,
      currentStock: { lte: db.product.fields.minStock },
    },
    select: {
      id: true,
      name: true,
      image: true,
      sku: true,
      barcode: true,
      currentStock: true,
      minStock: true,
      category: { select: { name: true } },
      brand: { select: { name: true } },
    },
  });
  // Ranked before cutting: a critical product may have more units than a mild one.
  const urgent = low
    .map((product) => ({ product, severity: severityOf(product.currentStock, product.minStock) }))
    .sort(
      (a, b) =>
        SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
        a.product.currentStock - b.product.currentStock ||
        a.product.name.localeCompare(b.product.name, 'es'),
    )
    .slice(0, MAX_STOCK_ALERTS);
  if (urgent.length === 0) return [];

  const today = businessDayKey(new Date());
  const sold = await unitsSoldByProduct(
    db,
    {
      organizationId: actor.organizationId,
      storeId,
      startDate: addDaysToBusinessDay(today, 1 - AVERAGE_DAYS),
      endDate: today,
    },
    urgent.map(({ product }) => product.id),
  );

  return urgent.map(({ product, severity }) => {
    const { currentStock, minStock } = product;
    const dailyAverage = (sold.get(product.id) ?? 0) / AVERAGE_DAYS;
    return {
      productId: product.id,
      productName: product.name,
      productImage: product.image,
      currentStock,
      minStock,
      stockDifference: currentStock - minStock,
      percentageRemaining: minStock > 0 ? round2((currentStock / minStock) * 100) : 0,
      severity,
      dailySalesAverage: round2(dailyAverage),
      daysUntilStockout: dailyAverage > 0 ? Math.max(0, Math.round(currentStock / dailyAverage)) : null,
      categoryName: product.category?.name ?? null,
      brandName: product.brand?.name ?? null,
      sku: product.sku,
      barcode: product.barcode,
    };
  });
}
