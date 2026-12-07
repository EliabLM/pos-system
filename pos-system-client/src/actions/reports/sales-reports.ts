'use server';

import { ActionResponse } from '@/interfaces';
import {
  SalesReportFilters,
  SalesSummary,
  SalesPeriodData,
  TopProductData,
} from '@/interfaces/reports';
import { businessDayRange, startOfBusinessDay } from '@/lib/time';
import { SaleScope, dailySales, periodOfDay, reportableSales, salesBySeller, salesPerProduct } from './report-sql';
import { prisma } from '../utils';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { invalidInput } from '../common.schemas';
import {
  REPORT_INPUT_ERROR,
  REPORT_ROLES,
  ScopedReportFilters,
  SalesReportInput,
  scopeReportFilters,
  salesReportFiltersSchema,
} from './reports.schemas';
import { Prisma } from '@/generated/prisma';

/**
 * Sales Reports Server Actions
 *
 * Comprehensive server actions for sales analytics and reporting.
 * All actions follow strict TypeScript typing (ZERO `any` types).
 */

// ===========================
// HELPER FUNCTIONS
// ===========================

/** Sales scope of a report for the SQL aggregations. */
function saleScope(filters: ScopedReportFilters<SalesReportInput>): SaleScope {
  return {
    organizationId: filters.organizationId,
    startDate: filters.dateRange.startDate,
    endDate: filters.dateRange.endDate,
    storeId: filters.storeId,
    customerId: filters.customerId,
    sellerId: filters.sellerId,
  };
}

/**
 * Build base where clause for sales queries
 */
function buildSalesWhereClause(filters: ScopedReportFilters<SalesReportInput>): Prisma.SaleWhereInput {
  const whereClause: Prisma.SaleWhereInput = {
    organizationId: filters.organizationId,
    ...reportableSales,
    saleDate: {
      ...businessDayRange(filters.dateRange.startDate, filters.dateRange.endDate),
    },
  };

  if (filters.storeId) {
    whereClause.storeId = filters.storeId;
  }

  if (filters.customerId) {
    whereClause.customerId = filters.customerId;
  }

  if (filters.sellerId) {
    whereClause.sellerId = filters.sellerId;
  }

  return whereClause;
}

// ===========================
// SERVER ACTIONS
// ===========================

/**
 * Get detailed sales report with summary and period breakdown
 *
 * @param filters - Sales report filters
 * @returns ActionResponse with sales data and summary
 */
export async function getSalesReport(
  rawFilters: SalesReportFilters
): Promise<ActionResponse<{ summary: SalesSummary; data: SalesPeriodData[] }>> {
  try {
    const actor = await requireActor({ roles: REPORT_ROLES });
    const filters = scopeReportFilters(actor, salesReportFiltersSchema, rawFilters);
    if (!filters) return invalidInput(REPORT_INPUT_ERROR);

    // One row per business day, aggregated in the database
    const days = await dailySales(saleScope(filters));

    let totalSales = 0;
    let totalRevenue = 0;
    let totalCost = 0;
    let totalItems = 0;

    const periodMap = new Map<string, {
      salesCount: number;
      revenue: number;
      cost: number;
      itemsSold: number;
    }>();

    for (const day of days) {
      totalSales += day.sales;
      totalRevenue += day.revenue;
      totalCost += day.cost;
      totalItems += day.items;

      const periodKey = periodOfDay(day.day, filters.period || 'day');
      const existing = periodMap.get(periodKey) || { salesCount: 0, revenue: 0, cost: 0, itemsSold: 0 };
      periodMap.set(periodKey, {
        salesCount: existing.salesCount + day.sales,
        revenue: existing.revenue + day.revenue,
        cost: existing.cost + day.cost,
        itemsSold: existing.itemsSold + day.items,
      });
    }

    const totalProfit = totalRevenue - totalCost;
    const profitMargin = totalRevenue > 0 ? (totalProfit / totalRevenue) * 100 : 0;
    const averageTicket = totalSales > 0 ? totalRevenue / totalSales : 0;

    const summary: SalesSummary = {
      totalSales,
      totalRevenue: Number(totalRevenue.toFixed(2)),
      totalCost: Number(totalCost.toFixed(2)),
      totalProfit: Number(totalProfit.toFixed(2)),
      profitMargin: Number(profitMargin.toFixed(2)),
      averageTicket: Number(averageTicket.toFixed(2)),
      totalItems,
    };

    // Convert period map to array
    const data: SalesPeriodData[] = Array.from(periodMap.entries()).map(([period, values]) => {
      const profit = values.revenue - values.cost;
      const margin = values.revenue > 0 ? (profit / values.revenue) * 100 : 0;

      return {
        period,
        date: startOfBusinessDay(period),
        salesCount: values.salesCount,
        revenue: Number(values.revenue.toFixed(2)),
        cost: Number(values.cost.toFixed(2)),
        profit: Number(profit.toFixed(2)),
        profitMargin: Number(margin.toFixed(2)),
        itemsSold: values.itemsSold,
      };
    });

    // Sort by date
    data.sort((a, b) => a.date.getTime() - b.date.getTime());

    return {
      status: 200,
      message: 'Reporte de ventas generado exitosamente',
      data: { summary, data },
    };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    console.error('Error generating sales report:', error);
    return {
      status: 500,
      message: 'Error al generar el reporte de ventas',
      data: null,
    };
  }
}

/**
 * Get sales aggregated by product
 *
 * @param filters - Sales report filters
 * @returns ActionResponse with product sales data
 */
export async function getSalesByProduct(
  rawFilters: SalesReportFilters
): Promise<ActionResponse<TopProductData[]>> {
  try {
    const actor = await requireActor({ roles: REPORT_ROLES });
    const filters = scopeReportFilters(actor, salesReportFiltersSchema, rawFilters);
    if (!filters) return invalidInput(REPORT_INPUT_ERROR);

    const whereClause = buildSalesWhereClause(filters);

    const organizationId = filters.organizationId;
    const rows = await salesPerProduct(
      { isDeleted: false, sale: whereClause },
      (ids) =>
        prisma.product.findMany({
          where: { id: { in: ids }, organizationId },
          include: {
            category: { select: { name: true } },
            brand: { select: { name: true } },
            unitMeasure: { select: { id: true, name: true, abbreviation: true } },
          },
        })
    );

    const productMap = new Map(
      rows.map(({ product, quantity, revenue, cost }) => [
        product.id,
        {
          productName: product.name,
          quantity,
          revenue,
          cost,
          category: product.category?.name,
          brand: product.brand?.name,
          unitMeasure: product.unitMeasure?.abbreviation,
          volume: product.volume,
          alcoholGrade: product.alcoholGrade,
          size: product.size,
          color: product.color,
        },
      ])
    );

    // Convert to array and calculate metrics
    const data: TopProductData[] = Array.from(productMap.entries()).map(([productId, values]) => {
      const profit = values.revenue - values.cost;
      const margin = values.revenue > 0 ? (profit / values.revenue) * 100 : 0;

      return {
        productId,
        productName: values.productName,
        quantity: values.quantity,
        revenue: Number(values.revenue.toFixed(2)),
        cost: Number(values.cost.toFixed(2)),
        profit: Number(profit.toFixed(2)),
        profitMargin: Number(margin.toFixed(2)),
        category: values.category,
        brand: values.brand,
        unitMeasure: values.unitMeasure,
        volume: values.volume,
        alcoholGrade: values.alcoholGrade,
        size: values.size,
        color: values.color,
      };
    });

    // Sort by revenue descending
    data.sort((a, b) => b.revenue - a.revenue);

    return {
      status: 200,
      message: 'Ventas por producto obtenidas exitosamente',
      data,
    };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    console.error('Error getting sales by product:', error);
    return {
      status: 500,
      message: 'Error al obtener ventas por producto',
      data: null,
    };
  }
}

/**
 * Get sales aggregated by category
 *
 * @param filters - Sales report filters
 * @returns ActionResponse with category sales data
 */
export async function getSalesByCategory(
  rawFilters: SalesReportFilters
): Promise<ActionResponse<Array<{
  categoryId: string;
  categoryName: string;
  salesCount: number;
  revenue: number;
  cost: number;
  profit: number;
  profitMargin: number;
  percentage: number;
}>>> {
  try {
    const actor = await requireActor({ roles: REPORT_ROLES });
    const filters = scopeReportFilters(actor, salesReportFiltersSchema, rawFilters);
    if (!filters) return invalidInput(REPORT_INPUT_ERROR);

    const whereClause = buildSalesWhereClause(filters);

    // Additional category filter if provided
    const categoryFilter = filters.categoryId ? { categoryId: filters.categoryId } : {};

    const organizationId = filters.organizationId;
    const rows = await salesPerProduct(
      { isDeleted: false, sale: whereClause, product: { ...categoryFilter, isDeleted: false } },
      (ids) =>
        prisma.product.findMany({
          where: { id: { in: ids }, organizationId },
          select: { id: true, costPrice: true, categoryId: true, category: { select: { name: true } } },
        })
    );

    // Aggregate by category
    const categoryMap = new Map<string, {
      categoryName: string;
      salesCount: number;
      revenue: number;
      cost: number;
    }>();

    let totalRevenue = 0;

    for (const { product, revenue, cost, lines } of rows) {
      const categoryId = product.categoryId || 'sin-categoria';
      const existing = categoryMap.get(categoryId) || {
        categoryName: product.category?.name || 'Sin Categoría',
        salesCount: 0,
        revenue: 0,
        cost: 0,
      };
      totalRevenue += revenue;
      categoryMap.set(categoryId, {
        categoryName: existing.categoryName,
        salesCount: existing.salesCount + lines,
        revenue: existing.revenue + revenue,
        cost: existing.cost + cost,
      });
    }

    // Convert to array with metrics
    const data = Array.from(categoryMap.entries()).map(([categoryId, values]) => {
      const profit = values.revenue - values.cost;
      const margin = values.revenue > 0 ? (profit / values.revenue) * 100 : 0;
      const percentage = totalRevenue > 0 ? (values.revenue / totalRevenue) * 100 : 0;

      return {
        categoryId,
        categoryName: values.categoryName,
        salesCount: values.salesCount,
        revenue: Number(values.revenue.toFixed(2)),
        cost: Number(values.cost.toFixed(2)),
        profit: Number(profit.toFixed(2)),
        profitMargin: Number(margin.toFixed(2)),
        percentage: Number(percentage.toFixed(2)),
      };
    });

    // Sort by revenue descending
    data.sort((a, b) => b.revenue - a.revenue);

    return {
      status: 200,
      message: 'Ventas por categoría obtenidas exitosamente',
      data,
    };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    console.error('Error getting sales by category:', error);
    return {
      status: 500,
      message: 'Error al obtener ventas por categoría',
      data: null,
    };
  }
}

/**
 * Get sales aggregated by payment method
 *
 * @param filters - Sales report filters
 * @returns ActionResponse with payment method sales data
 */
export async function getSalesByPayment(
  rawFilters: SalesReportFilters
): Promise<ActionResponse<Array<{
  paymentMethodId: string;
  paymentMethodName: string;
  paymentType: string;
  transactionCount: number;
  totalAmount: number;
  averageTicket: number;
  percentage: number;
}>>> {
  try {
    const actor = await requireActor({ roles: REPORT_ROLES });
    const filters = scopeReportFilters(actor, salesReportFiltersSchema, rawFilters);
    if (!filters) return invalidInput(REPORT_INPUT_ERROR);

    const whereClause = buildSalesWhereClause(filters);

    // Additional payment method filter if provided
    const paymentFilter = filters.paymentMethodId
      ? { paymentMethodId: filters.paymentMethodId }
      : {};

    const groups = await prisma.salePayment.groupBy({
      by: ['paymentMethodId'],
      where: { isDeleted: false, ...paymentFilter, sale: whereClause },
      _sum: { amount: true },
      _count: { _all: true },
    });
    const methods = groups.length
      ? await prisma.paymentMethod.findMany({
          where: { id: { in: groups.map((g) => g.paymentMethodId) }, organizationId: filters.organizationId },
          select: { id: true, name: true, type: true },
        })
      : [];
    const methodById = new Map(methods.map((m) => [m.id, m]));

    // Aggregate by payment method
    const paymentMap = new Map<string, {
      paymentMethodName: string;
      paymentType: string;
      transactionCount: number;
      totalAmount: number;
    }>();

    let grandTotal = 0;

    for (const group of groups) {
      const method = methodById.get(group.paymentMethodId);
      if (!method) continue;
      const amount = Number(group._sum.amount ?? 0);
      grandTotal += amount;
      paymentMap.set(group.paymentMethodId, {
        paymentMethodName: method.name,
        paymentType: method.type,
        transactionCount: group._count._all,
        totalAmount: amount,
      });
    }

    // Convert to array with metrics
    const data = Array.from(paymentMap.entries()).map(([paymentMethodId, values]) => {
      const averageTicket = values.transactionCount > 0
        ? values.totalAmount / values.transactionCount
        : 0;
      const percentage = grandTotal > 0 ? (values.totalAmount / grandTotal) * 100 : 0;

      return {
        paymentMethodId,
        paymentMethodName: values.paymentMethodName,
        paymentType: values.paymentType,
        transactionCount: values.transactionCount,
        totalAmount: Number(values.totalAmount.toFixed(2)),
        averageTicket: Number(averageTicket.toFixed(2)),
        percentage: Number(percentage.toFixed(2)),
      };
    });

    // Sort by total amount descending
    data.sort((a, b) => b.totalAmount - a.totalAmount);

    return {
      status: 200,
      message: 'Ventas por método de pago obtenidas exitosamente',
      data,
    };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    console.error('Error getting sales by payment:', error);
    return {
      status: 500,
      message: 'Error al obtener ventas por método de pago',
      data: null,
    };
  }
}

/**
 * Get sales aggregated by attributed seller (#75)
 *
 * @param filters - Sales report filters
 * @returns ActionResponse with seller performance data
 */
export async function getSalesBySeller(
  rawFilters: SalesReportFilters
): Promise<ActionResponse<Array<{
  sellerId: string;
  sellerName: string;
  salesCount: number;
  totalRevenue: number;
  averageTicket: number;
  totalItems: number;
}>>> {
  try {
    const actor = await requireActor({ roles: REPORT_ROLES });
    const filters = scopeReportFilters(actor, salesReportFiltersSchema, rawFilters);
    if (!filters) return invalidInput(REPORT_INPUT_ERROR);

    // Aggregate by attributed seller (not by the user who registered the sale)
    const sellerMap = new Map(
      (await salesBySeller(saleScope(filters))).map((row) => [
        row.sellerId,
        { sellerName: row.sellerName, salesCount: row.sales, totalRevenue: row.revenue, totalItems: row.items },
      ])
    );

    // Convert to array with metrics
    const data = Array.from(sellerMap.entries()).map(([sellerId, values]) => {
      const averageTicket = values.salesCount > 0
        ? values.totalRevenue / values.salesCount
        : 0;

      return {
        sellerId,
        sellerName: values.sellerName,
        salesCount: values.salesCount,
        totalRevenue: Number(values.totalRevenue.toFixed(2)),
        averageTicket: Number(averageTicket.toFixed(2)),
        totalItems: values.totalItems,
      };
    });

    // Sort by total revenue descending
    data.sort((a, b) => b.totalRevenue - a.totalRevenue);

    return {
      status: 200,
      message: 'Ventas por vendedor obtenidas exitosamente',
      data,
    };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    console.error('Error getting sales by seller:', error);
    return {
      status: 500,
      message: 'Error al obtener ventas por vendedor',
      data: null,
    };
  }
}
