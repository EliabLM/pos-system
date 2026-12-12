import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { businessDayStart, toBusinessDay } from '../../domain/business-day.js';
import { assertOwner } from '../../domain/owner-only.js';
import { customerPurchaseMonths, saleWhere, scopeBounds } from './report-queries.js';

export interface CustomerReportFilters {
  startDate: Date | string;
  endDate: Date | string;
  storeId?: string | undefined;
  customerId?: string | undefined;
  city?: string | undefined;
  department?: string | undefined;
}

export type CustomerReportDb = Pick<PrismaClient, '$queryRaw' | 'customer' | 'sale'>;

const round2 = (value: number): number => Number(value.toFixed(2));
const ratio = (total: number, count: number): number => (count > 0 ? round2(total / count) : 0);
const percent = (part: number, whole: number): number => (whole > 0 ? round2((part / whole) * 100) : 0);
const DAY_MS = 24 * 60 * 60 * 1000;

function customersWhere(actor: Actor, filters: Omit<CustomerReportFilters, 'startDate' | 'endDate'>): Prisma.CustomerWhereInput {
  return {
    organizationId: actor.organizationId,
    isDeleted: false,
    ...(filters.customerId ? { id: filters.customerId } : {}),
    ...(filters.city ? { city: { contains: filters.city, mode: 'insensitive' } } : {}),
    ...(filters.department ? { department: { contains: filters.department, mode: 'insensitive' } } : {}),
  };
}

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

export interface CustomerSummaryReport {
  totalCustomers: number;
  activeCustomers: number;
  newCustomers: number;
  totalPurchases: number;
  averagePurchaseValue: number;
  customerLifetimeValue: number;
}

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

export interface TopCustomerRow {
  customerId: string;
  customerName: string;
  email: string | null;
  totalPurchases: number;
  totalSpent: number;
  averageTicket: number;
  lastPurchaseDate: Date;
  frequency: number;
}

export type TopCustomersFilters = CustomerReportFilters & { minPurchases?: number | undefined };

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

export interface CustomerSegmentRow {
  segment: 'VIP' | 'Premium' | 'Regular' | 'Ocasional';
  customerCount: number;
  totalRevenue: number;
  averageSpent: number;
  percentage: number;
}

const SEGMENTS = [
  ['VIP', 0.1],
  ['Premium', 0.2],
  ['Regular', 0.4],
  ['Ocasional', null],
] as const;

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

export interface CustomerRetentionReport {
  retentionRate: number;
  churnRate: number;
  activeCustomers: number;
  inactiveCustomers: number;
  newCustomers: number;
  returningCustomers: number;
  averageDaysBetweenPurchases: number;
}

const ACTIVE_DAYS = 30;

function daysSince(date: Date, today: string): number {
  const from = businessDayStart(toBusinessDay(date)).getTime();
  return Math.max(0, Math.round((businessDayStart(today).getTime() - from) / DAY_MS));
}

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
  const today = toBusinessDay(new Date());
  const activeCustomers = purchases.filter((row) => daysSince(row.last, today) <= ACTIVE_DAYS).length;
  const returning = purchases.filter((row) => row.count > 1);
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

export interface CustomerActivityRow {
  segment: string;
  customerCount: number;
  percentage: number;
  averageSpent: number;
  daysSinceLastPurchase: number | null;
}

const ACTIVITY = [
  { segment: 'Activos (0-30 días)', upTo: ACTIVE_DAYS },
  { segment: 'Ocasionales (30-90 días)', upTo: 90 },
  { segment: 'Dormidos (90-180 días)', upTo: 180 },
  { segment: 'Inactivos (180+ días)', upTo: Infinity },
];
const WITHOUT_PURCHASES = 'Nuevos (sin compras)';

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
  const today = toBusinessDay(new Date());
  const aged = purchases.map((row) => ({ total: row.total, days: daysSince(row.last, today) }));
  let after = -Infinity;
  const rows: CustomerActivityRow[] = ACTIVITY.map(({ segment, upTo }) => {
    const from = after;
    after = upTo;
    const members = aged.filter(({ days }) => days > from && days <= upTo);
    return {
      segment,
      customerCount: members.length,
      percentage: percent(members.length, totalCustomers),
      averageSpent: ratio(members.reduce((sum, row) => sum + row.total, 0), members.length),
      daysSinceLastPurchase: members.length
        ? Math.round(members.reduce((sum, row) => sum + row.days, 0) / members.length)
        : null,
    };
  });
  const without = Math.max(0, totalCustomers - purchases.length);
  return [
    ...rows,
    {
      segment: WITHOUT_PURCHASES,
      customerCount: without,
      percentage: percent(without, totalCustomers),
      averageSpent: 0,
      daysSinceLastPurchase: null,
    },
  ];
}

export interface CustomerCohort {
  cohortMonth: string;
  cohortSize: number;
  retentionByMonth: Array<{
    month: number;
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
