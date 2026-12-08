'use server';

import { format } from 'date-fns';
import { businessDayRange, businessPeriodKey, businessDateTime, startOfBusinessDay } from '@/lib/time';
import { es } from 'date-fns/locale';
import { ActionResponse } from '@/interfaces';
import {
  CustomerReportFilters,
  CustomerSummary,
  TopCustomerData,
  CustomerRetentionData,
  CohortData,
  CustomerActivitySegment,
} from '@/interfaces/reports';
import { prisma } from '../utils';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { idSchema, invalidInput } from '../common.schemas';
import {
  REPORT_INPUT_ERROR,
  REPORT_ROLES,
  ScopedReportFilters,
  CustomerReportInput,
  scopeReportFilters,
  customerReportFiltersSchema,
} from './reports.schemas';
import { Prisma } from '@/generated/prisma/client';
import { customerPurchaseMonths, reportableSales } from './report-sql';

/** Most recent purchases a customer's history lists (the summary counts all of them). */
const PURCHASE_HISTORY_LIMIT = 200;

/**
 * Customer Reports Server Actions
 *
 * Comprehensive server actions for customer analytics and reporting.
 * All actions follow strict TypeScript typing (ZERO `any` types).
 */

// ===========================
// HELPER FUNCTIONS
// ===========================

/**
 * Build base where clause for customer queries
 */
function buildCustomerWhereClause(filters: ScopedReportFilters<CustomerReportInput>): Prisma.CustomerWhereInput {
  const whereClause: Prisma.CustomerWhereInput = {
    organizationId: filters.organizationId,
    isDeleted: false,
  };

  if (filters.customerId) {
    whereClause.id = filters.customerId;
  }

  if (filters.city) {
    whereClause.city = {
      contains: filters.city,
      mode: 'insensitive',
    };
  }

  if (filters.department) {
    whereClause.department = {
      contains: filters.department,
      mode: 'insensitive',
    };
  }

  return whereClause;
}

// ===========================
// SERVER ACTIONS
// ===========================

/**
 * Get customer summary report
 *
 * @param filters - Customer report filters
 * @returns ActionResponse with customer summary data
 */
export async function getCustomerSummary(
  rawFilters: CustomerReportFilters
): Promise<ActionResponse<CustomerSummary>> {
  try {
    const actor = await requireActor({ roles: REPORT_ROLES });
    const filters = scopeReportFilters(actor, customerReportFiltersSchema, rawFilters);
    if (!filters) return invalidInput(REPORT_INPUT_ERROR);

    const whereClause = buildCustomerWhereClause(filters);

    // Get total customers count
    const totalCustomers = await prisma.customer.count({
      where: whereClause,
    });

    // Get active customers (customers with at least one sale)
    const activeCustomers = await prisma.customer.count({
      where: {
        ...whereClause,
        sales: {
          some: {
            ...reportableSales,
            saleDate: {
              ...businessDayRange(filters.dateRange.startDate, filters.dateRange.endDate),
            },
          },
        },
      },
    });

    // Get new customers in the period
    const newCustomers = await prisma.customer.count({
      where: {
        ...whereClause,
        createdAt: {
          ...businessDayRange(filters.dateRange.startDate, filters.dateRange.endDate),
        },
      },
    });

    // Count and total of the period's sales
    const totals = await prisma.sale.aggregate({
      where: {
        organizationId: filters.organizationId,
        ...reportableSales,
        saleDate: {
          ...businessDayRange(filters.dateRange.startDate, filters.dateRange.endDate),
        },
        ...(filters.storeId && { storeId: filters.storeId }),
        ...(filters.customerId && { customerId: filters.customerId }),
      },
      _count: { id: true },
      _sum: { total: true },
    });

    const totalPurchases = totals._count.id;
    const totalRevenue = Number(totals._sum.total ?? 0);
    const averagePurchaseValue = totalPurchases > 0 ? totalRevenue / totalPurchases : 0;
    const customerLifetimeValue = activeCustomers > 0 ? totalRevenue / activeCustomers : 0;

    const summary: CustomerSummary = {
      totalCustomers,
      activeCustomers,
      newCustomers,
      totalPurchases,
      averagePurchaseValue: Number(averagePurchaseValue.toFixed(2)),
      customerLifetimeValue: Number(customerLifetimeValue.toFixed(2)),
    };

    return {
      status: 200,
      message: 'Resumen de clientes generado exitosamente',
      data: summary,
    };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    console.error('Error generating customer summary:', error);
    return {
      status: 500,
      message: 'Error al generar el resumen de clientes',
      data: null,
    };
  }
}

/**
 * Get top customers report
 *
 * @param filters - Customer report filters
 * @returns ActionResponse with top customers data
 */
export async function getTopCustomers(
  rawFilters: CustomerReportFilters
): Promise<ActionResponse<TopCustomerData[]>> {
  try {
    const actor = await requireActor({ roles: REPORT_ROLES });
    const filters = scopeReportFilters(actor, customerReportFiltersSchema, rawFilters);
    if (!filters) return invalidInput(REPORT_INPUT_ERROR);

    // Purchases per customer, grouped in the database
    const groups = await prisma.sale.groupBy({
      by: ['customerId'],
      where: {
        organizationId: filters.organizationId,
        ...reportableSales,
        saleDate: {
          ...businessDayRange(filters.dateRange.startDate, filters.dateRange.endDate),
        },
        ...(filters.storeId && { storeId: filters.storeId }),
        customerId: filters.customerId ?? { not: null },
      },
      _count: { _all: true },
      _sum: { total: true },
      _max: { saleDate: true },
    });
    const customerIds = groups.flatMap((g) => (g.customerId ? [g.customerId] : []));
    const customers = customerIds.length
      ? await prisma.customer.findMany({
          where: { id: { in: customerIds }, organizationId: filters.organizationId },
          select: { id: true, firstName: true, lastName: true, email: true },
        })
      : [];
    const customerById = new Map(customers.map((c) => [c.id, c]));

    const customerMap = new Map<string, {
      customerName: string;
      email: string | null;
      totalPurchases: number;
      totalSpent: number;
      lastPurchaseDate: Date;
    }>();

    for (const group of groups) {
      const customer = group.customerId ? customerById.get(group.customerId) : undefined;
      if (!customer || !group._max.saleDate) continue;
      customerMap.set(customer.id, {
        customerName: `${customer.firstName} ${customer.lastName}`,
        email: customer.email,
        totalPurchases: group._count._all,
        totalSpent: Number(group._sum.total ?? 0),
        lastPurchaseDate: group._max.saleDate,
      });
    }

    const data: TopCustomerData[] = Array.from(customerMap.entries()).map(([customerId, values]) => {
      const averageTicket = values.totalPurchases > 0 ? values.totalSpent / values.totalPurchases : 0;

      // Calculate purchase frequency (purchases per month)
      const periodDays = (filters.dateRange.endDate.getTime() - filters.dateRange.startDate.getTime()) / (1000 * 60 * 60 * 24);
      const periodMonths = periodDays / 30;
      const frequency = periodMonths > 0 ? values.totalPurchases / periodMonths : values.totalPurchases;

      return {
        customerId,
        customerName: values.customerName,
        email: values.email || undefined,
        totalPurchases: values.totalPurchases,
        totalSpent: Number(values.totalSpent.toFixed(2)),
        averageTicket: Number(averageTicket.toFixed(2)),
        lastPurchaseDate: values.lastPurchaseDate,
        frequency: Number(frequency.toFixed(2)),
      };
    });

    // Filter by minimum purchases if specified
    const filteredData = filters.minPurchases
      ? data.filter(customer => customer.totalPurchases >= filters.minPurchases!)
      : data;

    // Sort by total spent descending
    filteredData.sort((a, b) => b.totalSpent - a.totalSpent);

    return {
      status: 200,
      message: 'Mejores clientes obtenidos exitosamente',
      data: filteredData,
    };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    console.error('Error getting top customers:', error);
    return {
      status: 500,
      message: 'Error al obtener los mejores clientes',
      data: null,
    };
  }
}

/**
 * Get customer purchase history
 *
 * @param customerId - Customer ID
 * @param filters - Customer report filters
 * @returns ActionResponse with customer purchase history
 */
export async function getCustomerPurchaseHistory(
  customerId: string,
  rawFilters: CustomerReportFilters
): Promise<ActionResponse<{
  customer: {
    id: string;
    name: string;
    email: string | null;
    phone: string | null;
    city: string | null;
    department: string | null;
  };
  purchases: Array<{
    saleId: string;
    saleNumber: string;
    saleDate: Date;
    total: number;
    itemsCount: number;
    paymentMethods: string[];
    status: string;
  }>;
  summary: {
    totalPurchases: number;
    totalSpent: number;
    averageTicket: number;
    firstPurchase: Date | null;
    lastPurchase: Date | null;
  };
}>> {
  try {
    const actor = await requireActor({ roles: REPORT_ROLES });
    const filters = scopeReportFilters(actor, customerReportFiltersSchema, rawFilters);
    if (!filters) return invalidInput(REPORT_INPUT_ERROR);
    const customerIdParsed = idSchema.safeParse(customerId);
    if (!customerIdParsed.success) return invalidInput('Cliente inválido');

    // Get customer info
    const customer = await prisma.customer.findFirst({
      where: {
        id: customerIdParsed.data,
        organizationId: filters.organizationId,
        isDeleted: false,
      },
    });

    if (!customer) {
      return {
        status: 404,
        message: 'Cliente no encontrado',
        data: null,
      };
    }

    // Get customer sales
    const saleWhere: Prisma.SaleWhereInput = {
      customerId: customer.id,
      organizationId: filters.organizationId,
      ...reportableSales,
      saleDate: {
        ...businessDayRange(filters.dateRange.startDate, filters.dateRange.endDate),
      },
      ...(filters.storeId && { storeId: filters.storeId }),
    };

    // The list shows the most recent purchases; the summary covers all of them.
    const [totals, sales] = await Promise.all([
      prisma.sale.aggregate({
        where: saleWhere,
        _count: { id: true },
        _sum: { total: true },
        _min: { saleDate: true },
        _max: { saleDate: true },
      }),
      prisma.sale.findMany({
        where: saleWhere,
        include: {
          saleItems: {
            where: { isDeleted: false },
            select: { quantity: true },
          },
          salePayments: {
            where: { isDeleted: false },
            include: {
              paymentMethod: {
                select: { name: true },
              },
            },
          },
        },
        orderBy: [{ saleDate: 'desc' }, { id: 'desc' }],
        take: PURCHASE_HISTORY_LIMIT,
      }),
    ]);

    // Build purchases array
    const purchases = sales.map(sale => ({
      saleId: sale.id,
      saleNumber: sale.saleNumber,
      saleDate: sale.saleDate,
      total: Number(sale.total),
      itemsCount: sale.saleItems.reduce((sum, item) => sum + item.quantity, 0),
      paymentMethods: Array.from(
        new Set(sale.salePayments.map(p => p.paymentMethod.name))
      ),
      status: sale.status,
    }));

    // Calculate summary over every purchase in the range
    const totalSpent = Number(totals._sum.total ?? 0);
    const totalPurchases = totals._count.id;
    const averageTicket = totalPurchases > 0 ? totalSpent / totalPurchases : 0;
    const firstPurchase = totals._min.saleDate;
    const lastPurchase = totals._max.saleDate;

    return {
      status: 200,
      message: 'Historial de compras obtenido exitosamente',
      data: {
        customer: {
          id: customer.id,
          name: `${customer.firstName} ${customer.lastName}`,
          email: customer.email,
          phone: customer.phone,
          city: customer.city,
          department: customer.department,
        },
        purchases,
        summary: {
          totalPurchases,
          totalSpent: Number(totalSpent.toFixed(2)),
          averageTicket: Number(averageTicket.toFixed(2)),
          firstPurchase,
          lastPurchase,
        },
      },
    };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    console.error('Error getting customer purchase history:', error);
    return {
      status: 500,
      message: 'Error al obtener el historial de compras',
      data: null,
    };
  }
}

/**
 * Get customer segments by spending
 *
 * @param filters - Customer report filters
 * @returns ActionResponse with customer segments data
 */
export async function getCustomerSegments(
  rawFilters: CustomerReportFilters
): Promise<ActionResponse<Array<{
  segment: string;
  customerCount: number;
  totalRevenue: number;
  averageSpent: number;
  percentage: number;
}>>> {
  try {
    const actor = await requireActor({ roles: REPORT_ROLES });
    const filters = scopeReportFilters(actor, customerReportFiltersSchema, rawFilters);
    if (!filters) return invalidInput(REPORT_INPUT_ERROR);

    // Get all customers with their total spending
    const topCustomersResponse = await getTopCustomers(filters);

    if (!topCustomersResponse.data) {
      return {
        status: 500,
        message: 'Error al obtener los datos de clientes',
        data: null,
      };
    }

    const customers = topCustomersResponse.data;

    if (customers.length === 0) {
      return {
        status: 200,
        message: 'No hay clientes en el período seleccionado',
        data: [],
      };
    }

    // Calculate total revenue
    const totalRevenue = customers.reduce((sum, c) => sum + c.totalSpent, 0);

    // Define segments based on spending
    const sortedBySpent = [...customers].sort((a, b) => b.totalSpent - a.totalSpent);
    const totalCount = sortedBySpent.length;

    // VIP: Top 10% customers
    const vipCount = Math.max(1, Math.floor(totalCount * 0.1));
    const vipCustomers = sortedBySpent.slice(0, vipCount);
    const vipRevenue = vipCustomers.reduce((sum, c) => sum + c.totalSpent, 0);

    // Premium: Next 20% customers
    const premiumCount = Math.max(1, Math.floor(totalCount * 0.2));
    const premiumCustomers = sortedBySpent.slice(vipCount, vipCount + premiumCount);
    const premiumRevenue = premiumCustomers.reduce((sum, c) => sum + c.totalSpent, 0);

    // Regular: Next 40% customers
    const regularCount = Math.max(1, Math.floor(totalCount * 0.4));
    const regularCustomers = sortedBySpent.slice(vipCount + premiumCount, vipCount + premiumCount + regularCount);
    const regularRevenue = regularCustomers.reduce((sum, c) => sum + c.totalSpent, 0);

    // Occasional: Remaining customers
    const occasionalCustomers = sortedBySpent.slice(vipCount + premiumCount + regularCount);
    const occasionalRevenue = occasionalCustomers.reduce((sum, c) => sum + c.totalSpent, 0);

    const segments = [
      {
        segment: 'VIP',
        customerCount: vipCustomers.length,
        totalRevenue: Number(vipRevenue.toFixed(2)),
        averageSpent: vipCustomers.length > 0 ? Number((vipRevenue / vipCustomers.length).toFixed(2)) : 0,
        percentage: totalRevenue > 0 ? Number(((vipRevenue / totalRevenue) * 100).toFixed(2)) : 0,
      },
      {
        segment: 'Premium',
        customerCount: premiumCustomers.length,
        totalRevenue: Number(premiumRevenue.toFixed(2)),
        averageSpent: premiumCustomers.length > 0 ? Number((premiumRevenue / premiumCustomers.length).toFixed(2)) : 0,
        percentage: totalRevenue > 0 ? Number(((premiumRevenue / totalRevenue) * 100).toFixed(2)) : 0,
      },
      {
        segment: 'Regular',
        customerCount: regularCustomers.length,
        totalRevenue: Number(regularRevenue.toFixed(2)),
        averageSpent: regularCustomers.length > 0 ? Number((regularRevenue / regularCustomers.length).toFixed(2)) : 0,
        percentage: totalRevenue > 0 ? Number(((regularRevenue / totalRevenue) * 100).toFixed(2)) : 0,
      },
      {
        segment: 'Ocasional',
        customerCount: occasionalCustomers.length,
        totalRevenue: Number(occasionalRevenue.toFixed(2)),
        averageSpent: occasionalCustomers.length > 0 ? Number((occasionalRevenue / occasionalCustomers.length).toFixed(2)) : 0,
        percentage: totalRevenue > 0 ? Number(((occasionalRevenue / totalRevenue) * 100).toFixed(2)) : 0,
      },
    ];

    return {
      status: 200,
      message: 'Segmentos de clientes obtenidos exitosamente',
      data: segments,
    };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    console.error('Error getting customer segments:', error);
    return {
      status: 500,
      message: 'Error al obtener los segmentos de clientes',
      data: null,
    };
  }
}

/**
 * Get customer retention analysis
 *
 * @param filters - Customer report filters
 * @returns ActionResponse with customer retention data
 */
export async function getCustomerRetention(
  rawFilters: CustomerReportFilters
): Promise<ActionResponse<CustomerRetentionData>> {
  try {
    const actor = await requireActor({ roles: REPORT_ROLES });
    const filters = scopeReportFilters(actor, customerReportFiltersSchema, rawFilters);
    if (!filters) return invalidInput(REPORT_INPUT_ERROR);

    const whereClause = buildCustomerWhereClause(filters);

    // Get all customers
    // First and last purchase per customer in the range, grouped in the database.
    // Gaps between consecutive purchases add up to last − first.
    const [customerCount, groups] = await Promise.all([
      prisma.customer.count({ where: whereClause }),
      prisma.sale.groupBy({
        by: ['customerId'],
        where: {
          ...reportableSales,
          saleDate: {
            ...businessDayRange(filters.dateRange.startDate, filters.dateRange.endDate),
          },
          organizationId: filters.organizationId,
          customer: whereClause,
        },
        _count: { _all: true },
        _min: { saleDate: true },
        _max: { saleDate: true },
      }),
    ]);

    let activeCustomers = 0;
    // Customers without purchases in the range count as inactive
    let inactiveCustomers = Math.max(0, customerCount - groups.length);
    let newCustomers = 0;
    let returningCustomers = 0;
    let totalDaysBetweenPurchases = 0;
    let purchaseGapsCount = 0;

    const now = new Date();
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const rangeStart = startOfBusinessDay(filters.dateRange.startDate);

    for (const group of groups) {
      const count = group._count._all;
      const firstSale = group._min.saleDate;
      const lastSale = group._max.saleDate;
      if (!firstSale || !lastSale) continue;

      if (firstSale >= rangeStart && count === 1) {
        newCustomers++;
      } else if (count > 1) {
        returningCustomers++;
      }

      if (lastSale >= thirtyDaysAgo) {
        activeCustomers++;
      } else {
        inactiveCustomers++;
      }

      if (count > 1) {
        totalDaysBetweenPurchases += (lastSale.getTime() - firstSale.getTime()) / (1000 * 60 * 60 * 24);
        purchaseGapsCount += count - 1;
      }
    }

    const totalCustomersWithSales = activeCustomers + inactiveCustomers;
    const retentionRate = totalCustomersWithSales > 0
      ? (activeCustomers / totalCustomersWithSales) * 100
      : 0;
    const churnRate = 100 - retentionRate;
    const averageDaysBetweenPurchases = purchaseGapsCount > 0
      ? totalDaysBetweenPurchases / purchaseGapsCount
      : 0;

    const retentionData: CustomerRetentionData = {
      retentionRate: Number(retentionRate.toFixed(2)),
      churnRate: Number(churnRate.toFixed(2)),
      activeCustomers,
      inactiveCustomers,
      newCustomers,
      returningCustomers,
      averageDaysBetweenPurchases: Number(averageDaysBetweenPurchases.toFixed(1)),
    };

    return {
      status: 200,
      message: 'Análisis de retención obtenido exitosamente',
      data: retentionData,
    };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    console.error('Error getting customer retention:', error);
    return {
      status: 500,
      message: 'Error al obtener el análisis de retención',
      data: null,
    };
  }
}

/**
 * Get cohort analysis
 *
 * @param filters - Customer report filters
 * @returns ActionResponse with cohort analysis data
 */
export async function getCohortAnalysis(
  rawFilters: CustomerReportFilters
): Promise<ActionResponse<CohortData[]>> {
  try {
    const actor = await requireActor({ roles: REPORT_ROLES });
    const filters = scopeReportFilters(actor, customerReportFiltersSchema, rawFilters);
    if (!filters) return invalidInput(REPORT_INPUT_ERROR);

    // Get all customers with their first purchase date
    // Months with purchases per customer, grouped in the database
    const months = await customerPurchaseMonths(filters.organizationId);
    const monthsByCustomer = new Map<string, Set<string>>();
    for (const row of months) {
      const set = monthsByCustomer.get(row.customerId) ?? new Set<string>();
      set.add(row.month);
      monthsByCustomer.set(row.customerId, set);
    }

    // Cohort = business month of the first purchase
    const cohortMap = new Map<string, {
      customers: Array<{ customerId: string; months: Set<string> }>;
    }>();

    for (const [customerId, customerMonths] of monthsByCustomer) {
      const cohortKey = [...customerMonths].sort()[0];
      const existing = cohortMap.get(cohortKey) || { customers: [] };
      existing.customers.push({ customerId, months: customerMonths });
      cohortMap.set(cohortKey, existing);
    }

    const cohortData: CohortData[] = [];

    for (const [cohortMonth, cohortInfo] of cohortMap.entries()) {
      const cohortSize = cohortInfo.customers.length;
      const [cohortYear, cohortMonthNumber] = cohortMonth.split('-').map(Number);

      // Calculate retention for up to 12 months
      const retentionByMonth: CohortData['retentionByMonth'] = [];

      for (let monthOffset = 0; monthOffset <= 12; monthOffset++) {
        // Business months in America/Bogota: [monthStart, monthEnd]
        const monthStart = businessDateTime(cohortYear, cohortMonthNumber + monthOffset, 1);
        const monthKey = businessPeriodKey(monthStart, 'month').slice(0, 7);

        // Count customers who made a purchase in this month
        let retainedCount = 0;
        for (const customer of cohortInfo.customers) {
          const hadPurchaseInMonth = customer.months.has(monthKey);
          if (hadPurchaseInMonth) {
            retainedCount++;
          }
        }

        const retentionRate = cohortSize > 0 ? (retainedCount / cohortSize) * 100 : 0;

        retentionByMonth.push({
          month: monthOffset,
          monthLabel: format(monthStart, 'MMM yyyy', { locale: es }),
          retainedCustomers: retainedCount,
          retentionRate: Number(retentionRate.toFixed(2)),
        });
      }

      cohortData.push({
        cohortMonth,
        cohortSize,
        retentionByMonth,
      });
    }

    // Sort by cohort month descending (most recent first)
    cohortData.sort((a, b) => b.cohortMonth.localeCompare(a.cohortMonth));

    // Limit to last 12 cohorts
    const limitedCohortData = cohortData.slice(0, 12);

    return {
      status: 200,
      message: 'Análisis de cohortes obtenido exitosamente',
      data: limitedCohortData,
    };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    console.error('Error getting cohort analysis:', error);
    return {
      status: 500,
      message: 'Error al obtener el análisis de cohortes',
      data: null,
    };
  }
}

/**
 * Get customer activity segments
 *
 * @param filters - Customer report filters
 * @returns ActionResponse with customer activity segments
 */
export async function getCustomerActivitySegments(
  rawFilters: CustomerReportFilters
): Promise<ActionResponse<CustomerActivitySegment[]>> {
  try {
    const actor = await requireActor({ roles: REPORT_ROLES });
    const filters = scopeReportFilters(actor, customerReportFiltersSchema, rawFilters);
    if (!filters) return invalidInput(REPORT_INPUT_ERROR);

    // Get all customers with their sales
    const customerWhere = { organizationId: filters.organizationId, isDeleted: false };
    // Last purchase and spend per customer in the range, grouped in the database
    const [totalCustomers, groups] = await Promise.all([
      prisma.customer.count({ where: customerWhere }),
      prisma.sale.groupBy({
        by: ['customerId'],
        where: {
          organizationId: filters.organizationId,
          ...reportableSales,
          saleDate: {
            ...businessDayRange(filters.dateRange.startDate, filters.dateRange.endDate),
          },
          customer: customerWhere,
        },
        _sum: { total: true },
        _max: { saleDate: true },
      }),
    ]);

    const now = new Date();

    // Segment customers based on purchase recency
    const segments = {
      active: [] as Array<{ totalSpent: number }>,      // Last 30 days
      occasional: [] as Array<{ totalSpent: number }>,  // 30-90 days
      dormant: [] as Array<{ totalSpent: number }>,     // 90-180 days
      inactive: [] as Array<{ totalSpent: number }>,    // 180+ days
      new: [] as Array<{ totalSpent: number }>,         // No purchases
    };

    for (const group of groups) {
      const lastPurchase = group._max.saleDate;
      if (!lastPurchase) continue;
      const daysSinceLastPurchase =
        (now.getTime() - lastPurchase.getTime()) / (1000 * 60 * 60 * 24);
      const totalSpent = Number(group._sum.total ?? 0);

      if (daysSinceLastPurchase <= 30) {
        segments.active.push({ totalSpent });
      } else if (daysSinceLastPurchase <= 90) {
        segments.occasional.push({ totalSpent });
      } else if (daysSinceLastPurchase <= 180) {
        segments.dormant.push({ totalSpent });
      } else {
        segments.inactive.push({ totalSpent });
      }
    }

    // Customers without purchases in the range
    const withoutPurchases = Math.max(0, totalCustomers - groups.length);
    for (let i = 0; i < withoutPurchases; i++) segments.new.push({ totalSpent: 0 });


    const segmentData: CustomerActivitySegment[] = [
      {
        segment: 'Activos (0-30 días)',
        customerCount: segments.active.length,
        percentage: totalCustomers > 0 ? Number(((segments.active.length / totalCustomers) * 100).toFixed(2)) : 0,
        averageSpent: segments.active.length > 0
          ? Number((segments.active.reduce((sum, c) => sum + c.totalSpent, 0) / segments.active.length).toFixed(2))
          : 0,
        daysSinceLastPurchase: 15,
      },
      {
        segment: 'Ocasionales (30-90 días)',
        customerCount: segments.occasional.length,
        percentage: totalCustomers > 0 ? Number(((segments.occasional.length / totalCustomers) * 100).toFixed(2)) : 0,
        averageSpent: segments.occasional.length > 0
          ? Number((segments.occasional.reduce((sum, c) => sum + c.totalSpent, 0) / segments.occasional.length).toFixed(2))
          : 0,
        daysSinceLastPurchase: 60,
      },
      {
        segment: 'Dormidos (90-180 días)',
        customerCount: segments.dormant.length,
        percentage: totalCustomers > 0 ? Number(((segments.dormant.length / totalCustomers) * 100).toFixed(2)) : 0,
        averageSpent: segments.dormant.length > 0
          ? Number((segments.dormant.reduce((sum, c) => sum + c.totalSpent, 0) / segments.dormant.length).toFixed(2))
          : 0,
        daysSinceLastPurchase: 135,
      },
      {
        segment: 'Inactivos (180+ días)',
        customerCount: segments.inactive.length,
        percentage: totalCustomers > 0 ? Number(((segments.inactive.length / totalCustomers) * 100).toFixed(2)) : 0,
        averageSpent: segments.inactive.length > 0
          ? Number((segments.inactive.reduce((sum, c) => sum + c.totalSpent, 0) / segments.inactive.length).toFixed(2))
          : 0,
        daysSinceLastPurchase: 270,
      },
      {
        segment: 'Nuevos (sin compras)',
        customerCount: segments.new.length,
        percentage: totalCustomers > 0 ? Number(((segments.new.length / totalCustomers) * 100).toFixed(2)) : 0,
        averageSpent: 0,
      },
    ];

    return {
      status: 200,
      message: 'Segmentos de actividad obtenidos exitosamente',
      data: segmentData,
    };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    console.error('Error getting customer activity segments:', error);
    return {
      status: 500,
      message: 'Error al obtener los segmentos de actividad',
      data: null,
    };
  }
}
