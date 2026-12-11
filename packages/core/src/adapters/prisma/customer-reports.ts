import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { businessDayStart, toBusinessDay } from '../../domain/business-day.js';
import { assertOwner } from '../../domain/owner-only.js';
import { customerPurchaseMonths, saleWhere, scopeBounds } from './report-queries.js';

/**
 * The customer reports (#361). The owner's only, as in the web. The web's
 * actions and the API call these, so both give the same numbers.
 *
 * They read the live customers of the organization and their sales: a sale
 * without a customer, or of a deleted one, is in none of them. Amounts are COP
 * rounded to two decimals; days are business days of America/Bogota.
 */
export interface CustomerReportFilters {
  /** First business day, `YYYY-MM-DD` (or an instant: its business day). */
  startDate: Date | string;
  /** Last business day, included. */
  endDate: Date | string;
  /** Only the sales of this store; customers belong to the organization. */
  storeId?: string | undefined;
  customerId?: string | undefined;
  /** Part of the customer's city, ignoring case. */
  city?: string | undefined;
  /** Part of the customer's department, ignoring case. */
  department?: string | undefined;
}

/** The read access the customer reports need. */
export type CustomerReportDb = Pick<PrismaClient, '$queryRaw' | 'customer' | 'sale'>;

const round2 = (value: number): number => Number(value.toFixed(2));
const ratio = (total: number, count: number): number => (count > 0 ? round2(total / count) : 0);
const percent = (part: number, whole: number): number => (whole > 0 ? round2((part / whole) * 100) : 0);
const DAY_MS = 24 * 60 * 60 * 1000;

/** The customers a report is about. */
function customersWhere(actor: Actor, filters: Omit<CustomerReportFilters, 'startDate' | 'endDate'>): Prisma.CustomerWhereInput {
  return {
    organizationId: actor.organizationId,
    isDeleted: false,
    ...(filters.customerId ? { id: filters.customerId } : {}),
    ...(filters.city ? { city: { contains: filters.city, mode: 'insensitive' } } : {}),
    ...(filters.department ? { department: { contains: filters.department, mode: 'insensitive' } } : {}),
  };
}

/** The purchases of those customers: their sales in the range and the store. */
function purchasesWhere(actor: Actor, filters: CustomerReportFilters): Prisma.SaleWhereInput {
  return {
    ...saleWhere({
      organizationId: actor.organizationId,
      startDate: filters.startDate,
      endDate: filters.endDate,
      storeId: filters.storeId,
    }),
    customer: customersWhere(actor, filters),
  };
}

interface CustomerPurchases {
  customerId: string;
  count: number;
  total: number;
  first: Date;
  last: Date;
}

/** Count, total and first and last date of each customer's purchases, grouped in the database. */
async function purchasesPerCustomer(db: CustomerReportDb, where: Prisma.SaleWhereInput): Promise<CustomerPurchases[]> {
  const groups = await db.sale.groupBy({
    by: ['customerId'],
    where,
    _count: { _all: true },
    _sum: { total: true },
    _min: { saleDate: true },
    _max: { saleDate: true },
  });
  return groups.flatMap((group) => {
    const { saleDate: first } = group._min;
    const { saleDate: last } = group._max;
    if (!group.customerId || !first || !last) return [];
    return [{ customerId: group.customerId, count: group._count._all, total: Number(group._sum.total ?? 0), first, last }];
  });
}

// ---------------------------------------------------------------------------
// Summary

export interface CustomerSummaryReport {
  totalCustomers: number;
  /** Customers with at least one purchase in the range. */
  activeCustomers: number;
  /** Customers registered in the range. */
  newCustomers: number;
  totalPurchases: number;
  averagePurchaseValue: number;
  /** What was sold to customers over the active ones. */
  customerLifetimeValue: number;
}

/** How many customers there are, how many bought or are new in the range, and what they bought. */
export async function getCustomerSummaryReport(
  db: CustomerReportDb,
  actor: Actor,
  filters: CustomerReportFilters,
): Promise<CustomerSummaryReport> {
  assertOwner(actor);
  const customers = customersWhere(actor, filters);
  const purchases = purchasesWhere(actor, filters);
  const [totalCustomers, activeCustomers, newCustomers, totals] = await Promise.all([
    db.customer.count({ where: customers }),
    db.customer.count({ where: { ...customers, sales: { some: purchases } } }),
    db.customer.count({ where: { ...customers, createdAt: scopeBounds(filters) } }),
    db.sale.aggregate({ where: purchases, _count: { id: true }, _sum: { total: true } }),
  ]);
  const totalPurchases = totals._count.id;
  const revenue = Number(totals._sum.total ?? 0);
  return {
    totalCustomers,
    activeCustomers,
    newCustomers,
    totalPurchases,
    averagePurchaseValue: ratio(revenue, totalPurchases),
    customerLifetimeValue: ratio(revenue, activeCustomers),
  };
}

// ---------------------------------------------------------------------------
// Top customers

export interface TopCustomerRow {
  customerId: string;
  customerName: string;
  email: string | null;
  totalPurchases: number;
  totalSpent: number;
  averageTicket: number;
  lastPurchaseDate: Date;
  /** Purchases per month of 30 days of the range. */
  frequency: number;
}

export type TopCustomersFilters = CustomerReportFilters & { minPurchases?: number | undefined };

/** Each customer who bought in the range, the one who spent the most first. */
export async function getTopCustomersReport(
  db: CustomerReportDb,
  actor: Actor,
  filters: TopCustomersFilters,
): Promise<TopCustomerRow[]> {
  assertOwner(actor);
  const purchases = (await purchasesPerCustomer(db, purchasesWhere(actor, filters))).filter(
    (row) => row.count >= (filters.minPurchases ?? 0),
  );
  const customers = purchases.length
    ? await db.customer.findMany({
        where: { id: { in: purchases.map((row) => row.customerId) }, organizationId: actor.organizationId },
        select: { id: true, firstName: true, lastName: true, email: true },
      })
    : [];
  const customerById = new Map(customers.map((customer) => [customer.id, customer]));

  const start = businessDayStart(toBusinessDay(filters.startDate));
  const end = businessDayStart(toBusinessDay(filters.endDate));
  const months = ((end.getTime() - start.getTime()) / DAY_MS + 1) / 30;

  return purchases
    .flatMap((row) => {
      const customer = customerById.get(row.customerId);
      if (!customer) return [];
      return [
        {
          customerId: customer.id,
          customerName: `${customer.firstName} ${customer.lastName}`,
          email: customer.email || null,
          totalPurchases: row.count,
          totalSpent: round2(row.total),
          averageTicket: ratio(row.total, row.count),
          lastPurchaseDate: row.last,
          frequency: round2(row.count / months),
        },
      ];
    })
    .sort((a, b) => b.totalSpent - a.totalSpent || a.customerName.localeCompare(b.customerName, 'es'));
}

// ---------------------------------------------------------------------------
// Segments by spending

export interface CustomerSegmentRow {
  segment: 'VIP' | 'Premium' | 'Regular' | 'Ocasional';
  customerCount: number;
  totalRevenue: number;
  averageSpent: number;
  /** Share of what every segment bought, in percent. */
  percentage: number;
}

/** Share of the customers of each segment, in order of spending; Ocasional takes the rest. */
const SEGMENTS = [
  ['VIP', 0.1],
  ['Premium', 0.2],
  ['Regular', 0.4],
  ['Ocasional', null],
] as const;

/**
 * The customers of the range split by what they spent: the top 10% are VIP,
 * the next 20% Premium, the next 40% Regular (each at least one customer) and
 * the rest Ocasional. No rows without purchases.
 */
export async function getCustomerSegmentsReport(
  db: CustomerReportDb,
  actor: Actor,
  filters: TopCustomersFilters,
): Promise<CustomerSegmentRow[]> {
  const customers = await getTopCustomersReport(db, actor, filters);
  if (customers.length === 0) return [];
  const total = customers.reduce((sum, customer) => sum + customer.totalSpent, 0);
  let from = 0;
  return SEGMENTS.map(([segment, share]) => {
    const size = share === null ? customers.length : Math.max(1, Math.floor(customers.length * share));
    const members = customers.slice(from, from + size);
    from += size;
    const revenue = members.reduce((sum, customer) => sum + customer.totalSpent, 0);
    return {
      segment,
      customerCount: members.length,
      totalRevenue: round2(revenue),
      averageSpent: ratio(revenue, members.length),
      percentage: percent(revenue, total),
    };
  });
}

// ---------------------------------------------------------------------------
// Retention

export interface CustomerRetentionReport {
  /** Active customers over all of them, in percent. */
  retentionRate: number;
  churnRate: number;
  /** Their last purchase of the range was 30 days ago or less. */
  activeCustomers: number;
  inactiveCustomers: number;
  /** With a single purchase in the range. */
  newCustomers: number;
  /** With more than one purchase in the range. */
  returningCustomers: number;
  averageDaysBetweenPurchases: number;
}

const ACTIVE_DAYS = 30;
const daysSince = (date: Date, now: number): number => (now - date.getTime()) / DAY_MS;

/** How many customers are still buying, from the purchases of the range, looking back from today. */
export async function getCustomerRetentionReport(
  db: CustomerReportDb,
  actor: Actor,
  filters: CustomerReportFilters,
): Promise<CustomerRetentionReport> {
  assertOwner(actor);
  const [totalCustomers, purchases] = await Promise.all([
    db.customer.count({ where: customersWhere(actor, filters) }),
    purchasesPerCustomer(db, purchasesWhere(actor, filters)),
  ]);
  const now = Date.now();
  const activeCustomers = purchases.filter((row) => daysSince(row.last, now) <= ACTIVE_DAYS).length;
  const returning = purchases.filter((row) => row.count > 1);
  // The gaps between consecutive purchases add up to last − first.
  const gapDays = returning.reduce((sum, row) => sum + (row.last.getTime() - row.first.getTime()) / DAY_MS, 0);
  const gaps = returning.reduce((sum, row) => sum + row.count - 1, 0);
  const retentionRate = percent(activeCustomers, totalCustomers);
  return {
    retentionRate,
    churnRate: round2(100 - retentionRate),
    activeCustomers,
    inactiveCustomers: totalCustomers - activeCustomers,
    newCustomers: purchases.length - returning.length,
    returningCustomers: returning.length,
    averageDaysBetweenPurchases: gaps > 0 ? Number((gapDays / gaps).toFixed(1)) : 0,
  };
}

// ---------------------------------------------------------------------------
// Activity

export interface CustomerActivityRow {
  segment: string;
  customerCount: number;
  /** Share of all the customers, in percent. */
  percentage: number;
  /** What each one spent in the range, on average. */
  averageSpent: number;
  /** A fixed reference of the segment (the middle of it), not an average. */
  daysSinceLastPurchase?: number;
}

/** By days since the last purchase: up to `upTo`, shown as `reference`. */
const ACTIVITY = [
  { segment: 'Activos (0-30 días)', upTo: ACTIVE_DAYS, reference: 15 },
  { segment: 'Ocasionales (30-90 días)', upTo: 90, reference: 60 },
  { segment: 'Dormidos (90-180 días)', upTo: 180, reference: 135 },
  { segment: 'Inactivos (180+ días)', upTo: Infinity, reference: 270 },
];
const WITHOUT_PURCHASES = 'Nuevos (sin compras)';

/**
 * The customers by how long ago they last bought in the range, looking back
 * from today; the ones who did not buy in it go last.
 */
export async function getCustomerActivityReport(
  db: CustomerReportDb,
  actor: Actor,
  filters: CustomerReportFilters,
): Promise<CustomerActivityRow[]> {
  assertOwner(actor);
  const [totalCustomers, purchases] = await Promise.all([
    db.customer.count({ where: customersWhere(actor, filters) }),
    purchasesPerCustomer(db, purchasesWhere(actor, filters)),
  ]);
  const now = Date.now();
  let after = -Infinity;
  const rows: CustomerActivityRow[] = ACTIVITY.map(({ segment, upTo, reference }) => {
    const from = after;
    after = upTo;
    const members = purchases.filter((row) => {
      const days = daysSince(row.last, now);
      return days > from && days <= upTo;
    });
    return {
      segment,
      customerCount: members.length,
      percentage: percent(members.length, totalCustomers),
      averageSpent: ratio(members.reduce((sum, row) => sum + row.total, 0), members.length),
      daysSinceLastPurchase: reference,
    };
  });
  const without = Math.max(0, totalCustomers - purchases.length);
  return [
    ...rows,
    { segment: WITHOUT_PURCHASES, customerCount: without, percentage: percent(without, totalCustomers), averageSpent: 0 },
  ];
}

// ---------------------------------------------------------------------------
// Cohorts

export interface CustomerCohort {
  /** Business month of the first purchase, `YYYY-MM`. */
  cohortMonth: string;
  cohortSize: number;
  /** The month of the first purchase (0) and the 12 that follow it. */
  retentionByMonth: Array<{
    month: number;
    /** `YYYY-MM`. */
    calendarMonth: string;
    retainedCustomers: number;
    retentionRate: number;
  }>;
}

const MAX_COHORTS = 12;
const monthAfter = (month: string, offset: number): string => {
  const [year, number] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(year, number - 1 + offset, 1)).toISOString().slice(0, 7);
};

/**
 * The customers grouped by the month they first bought, and how many of each
 * group bought again in each of the following months. It reads the whole
 * history, not a date range; the 12 most recent cohorts, newest first.
 */
export async function getCustomerCohortReport(
  db: CustomerReportDb,
  actor: Actor,
  filters: { storeId?: string | undefined } = {},
): Promise<CustomerCohort[]> {
  assertOwner(actor);
  const rows = await customerPurchaseMonths(db, actor.organizationId, filters.storeId);
  const monthsByCustomer = new Map<string, Set<string>>();
  for (const row of rows) {
    monthsByCustomer.set(row.customerId, (monthsByCustomer.get(row.customerId) ?? new Set()).add(row.month));
  }
  const cohorts = new Map<string, Array<Set<string>>>();
  for (const months of monthsByCustomer.values()) {
    const first = [...months].sort()[0]!;
    cohorts.set(first, [...(cohorts.get(first) ?? []), months]);
  }
  return [...cohorts.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .slice(0, MAX_COHORTS)
    .map(([cohortMonth, customers]) => ({
      cohortMonth,
      cohortSize: customers.length,
      retentionByMonth: Array.from({ length: 13 }, (_, month) => {
        const calendarMonth = monthAfter(cohortMonth, month);
        const retainedCustomers = customers.filter((months) => months.has(calendarMonth)).length;
        return { month, calendarMonth, retainedCustomers, retentionRate: percent(retainedCustomers, customers.length) };
      }),
    }));
}
