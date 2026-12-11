'use server';

import { businessDayRange } from '@/lib/time';
import { SaleScope, dailyPaymentsByMethod, dailySales, periodOfDay, reportableSales, salesPerProduct } from '@pos/core/report-queries';
import { ActionResponse } from '@/interfaces';
import { prisma } from '../utils';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { invalidInput } from '../common.schemas';
import {
  REPORT_INPUT_ERROR,
  REPORT_ROLES,
  ScopedReportFilters,
  FinancialReportInput,
  scopeReportFilters,
  financialReportFiltersSchema,
} from './reports.schemas';
import { Prisma } from '@pos/core/prisma/client';

/**
 * Financial Reports Server Actions
 *
 * Comprehensive server actions for financial analytics and reporting.
 * All actions follow strict TypeScript typing (ZERO `any` types).
 */

// ===========================
// TYPE DEFINITIONS
// ===========================

/**
 * Financial report filters
 */
export interface FinancialReportFilters {
  storeId?: string;
  startDate: string;
  endDate: string;
  compareWithPrevious?: boolean;
}

/**
 * Profit & Loss summary data
 */
interface ProfitLossSummary {
  totalRevenue: number;
  costOfGoodsSold: number;
  grossProfit: number;
  grossMargin: number; // percentage
  operatingExpenses: number;
  netProfit: number;
  netMargin: number; // percentage
}

/**
 * Profit & Loss period data
 */
interface ProfitLossPeriodData {
  period: string;
  revenue: number;
  cogs: number;
  grossProfit: number;
  netProfit: number;
}

/**
 * Comparison data for P&L
 */
interface ProfitLossComparison {
  revenueChange: number; // percentage
  profitChange: number; // percentage
}

/**
 * Complete Profit & Loss data
 */
export interface ProfitLossData {
  summary: ProfitLossSummary;
  data: ProfitLossPeriodData[];
  comparison?: ProfitLossComparison;
}

/**
 * Product profitability data
 */
interface ProductProfitability {
  productId: string;
  productName: string;
  revenue: number;
  cost: number;
  profit: number;
  margin: number; // percentage
  units: number;
}

/**
 * Category profitability data
 */
interface CategoryProfitability {
  categoryId: string;
  categoryName: string;
  revenue: number;
  cost: number;
  profit: number;
  margin: number; // percentage
}

/**
 * Profitability summary
 */
interface ProfitabilitySummary {
  averageMargin: number;
  topMarginProduct: string;
  topRevenueProduct: string;
}

/**
 * Complete profitability analysis data
 */
export interface ProfitabilityData {
  byProduct: ProductProfitability[];
  byCategory: CategoryProfitability[];
  summary: ProfitabilitySummary;
}

/**
 * Cash flow by payment method
 */
interface CashByMethod {
  method: string;
  amount: number;
}

/**
 * Cash flow summary
 */
interface CashFlowSummary {
  cashInflows: number;
  cashOutflows: number;
  netCashFlow: number;
  cashByMethod: CashByMethod[];
}

/**
 * Cash flow period data
 */
interface CashFlowPeriodData {
  period: string;
  inflows: number;
  outflows: number;
  net: number;
}

/**
 * Complete cash flow data
 */
export interface CashFlowData {
  summary: CashFlowSummary;
  data: CashFlowPeriodData[];
}

// ===========================
// HELPER FUNCTIONS
// ===========================

/** Sales scope of a financial report for the SQL aggregations. */
function saleScope(filters: ScopedReportFilters<FinancialReportInput>): SaleScope {
  return {
    organizationId: filters.organizationId,
    startDate: filters.startDate,
    endDate: filters.endDate,
    storeId: filters.storeId,
  };
}

/**
 * Determine period type based on date range
 */
function determinePeriod(startDate: Date, endDate: Date): 'day' | 'week' | 'month' | 'year' {
  const daysDiff = Math.floor((endDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24));

  if (daysDiff <= 7) return 'day';
  if (daysDiff <= 60) return 'week';
  if (daysDiff <= 365) return 'month';
  return 'year';
}

/**
 * Build base where clause for sales queries
 */
function buildSalesWhereClause(filters: ScopedReportFilters<FinancialReportInput>): Prisma.SaleWhereInput {
  const whereClause: Prisma.SaleWhereInput = {
    organizationId: filters.organizationId,
    ...reportableSales,
    saleDate: {
      ...businessDayRange(filters.startDate, filters.endDate),
    },
  };

  if (filters.storeId) {
    whereClause.storeId = filters.storeId;
  }

  return whereClause;
}

// ===========================
// SERVER ACTIONS
// ===========================

/**
 * Get Profit & Loss report with revenue, costs, and margins
 *
 * @param filters - Financial report filters
 * @returns ActionResponse with P&L data
 */
export async function getProfitLossReport(
  rawFilters: FinancialReportFilters
): Promise<ActionResponse<ProfitLossData>> {
  try {
    const actor = await requireActor({ roles: REPORT_ROLES });
    const filters = scopeReportFilters(actor, financialReportFiltersSchema, rawFilters);
    if (!filters) return invalidInput(REPORT_INPUT_ERROR);

    const { startDate, endDate } = filters;
    const period = determinePeriod(startDate, endDate);

    // One row per business day, aggregated in the database
    const days = await dailySales(prisma, saleScope(filters));

    let totalRevenue = 0;
    let totalCOGS = 0;

    const periodMap = new Map<string, {
      revenue: number;
      cogs: number;
    }>();

    for (const day of days) {
      totalRevenue += day.revenue;
      totalCOGS += day.cost;

      const periodKey = periodOfDay(day.day, period);
      const existing = periodMap.get(periodKey) || { revenue: 0, cogs: 0 };
      periodMap.set(periodKey, {
        revenue: existing.revenue + day.revenue,
        cogs: existing.cogs + day.cost,
      });
    }

    const grossProfit = totalRevenue - totalCOGS;
    const grossMargin = totalRevenue > 0 ? (grossProfit / totalRevenue) * 100 : 0;

    // Note: Operating expenses not tracked in current schema, so netProfit = grossProfit
    const operatingExpenses = 0;
    const netProfit = grossProfit - operatingExpenses;
    const netMargin = totalRevenue > 0 ? (netProfit / totalRevenue) * 100 : 0;

    const summary: ProfitLossSummary = {
      totalRevenue: Number(totalRevenue.toFixed(2)),
      costOfGoodsSold: Number(totalCOGS.toFixed(2)),
      grossProfit: Number(grossProfit.toFixed(2)),
      grossMargin: Number(grossMargin.toFixed(2)),
      operatingExpenses: Number(operatingExpenses.toFixed(2)),
      netProfit: Number(netProfit.toFixed(2)),
      netMargin: Number(netMargin.toFixed(2)),
    };

    // Convert period map to array
    const data: ProfitLossPeriodData[] = Array.from(periodMap.entries()).map(([period, values]) => {
      const gross = values.revenue - values.cogs;
      const net = gross - 0; // No operating expenses

      return {
        period,
        revenue: Number(values.revenue.toFixed(2)),
        cogs: Number(values.cogs.toFixed(2)),
        grossProfit: Number(gross.toFixed(2)),
        netProfit: Number(net.toFixed(2)),
      };
    });

    // Sort by period
    data.sort((a, b) => a.period.localeCompare(b.period));

    // TODO: Implement comparison with previous period if requested
    const comparison = undefined;

    return {
      status: 200,
      message: 'Reporte de Ganancia y Pérdida generado exitosamente',
      data: { summary, data, comparison },
    };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    console.error('Error generating P&L report:', error);
    return {
      status: 500,
      message: 'Error al generar el reporte de Ganancia y Pérdida',
      data: null,
    };
  }
}

/**
 * Get profitability analysis by product and category
 *
 * @param filters - Financial report filters
 * @returns ActionResponse with profitability data
 */
export async function getProfitabilityReport(
  rawFilters: FinancialReportFilters
): Promise<ActionResponse<ProfitabilityData>> {
  try {
    const actor = await requireActor({ roles: REPORT_ROLES });
    const filters = scopeReportFilters(actor, financialReportFiltersSchema, rawFilters);
    if (!filters) return invalidInput(REPORT_INPUT_ERROR);

    const whereClause = buildSalesWhereClause(filters);
    const organizationId = filters.organizationId;

    // Units and revenue per product, grouped in the database
    const rows = await salesPerProduct(
      prisma,
      { isDeleted: false, sale: whereClause },
      (ids) =>
        prisma.product.findMany({
          where: { id: { in: ids }, organizationId },
          select: { id: true, name: true, costPrice: true, categoryId: true, category: { select: { name: true } } },
        })
    );

    const productMap = new Map<string, {
      productName: string;
      revenue: number;
      cost: number;
      units: number;
    }>();

    const categoryMap = new Map<string, {
      categoryName: string;
      revenue: number;
      cost: number;
    }>();

    for (const { product, revenue, cost, quantity } of rows) {
      productMap.set(product.id, { productName: product.name, revenue, cost, units: quantity });

      const categoryId = product.categoryId || 'sin-categoria';
      const existingCategory = categoryMap.get(categoryId) || {
        categoryName: product.category?.name || 'Sin Categoría',
        revenue: 0,
        cost: 0,
      };
      categoryMap.set(categoryId, {
        categoryName: existingCategory.categoryName,
        revenue: existingCategory.revenue + revenue,
        cost: existingCategory.cost + cost,
      });
    }

    const byProduct: ProductProfitability[] = Array.from(productMap.entries()).map(([productId, values]) => {
      const profit = values.revenue - values.cost;
      const margin = values.revenue > 0 ? (profit / values.revenue) * 100 : 0;

      return {
        productId,
        productName: values.productName,
        revenue: Number(values.revenue.toFixed(2)),
        cost: Number(values.cost.toFixed(2)),
        profit: Number(profit.toFixed(2)),
        margin: Number(margin.toFixed(2)),
        units: values.units,
      };
    });

    const byCategory: CategoryProfitability[] = Array.from(categoryMap.entries()).map(([categoryId, values]) => {
      const profit = values.revenue - values.cost;
      const margin = values.revenue > 0 ? (profit / values.revenue) * 100 : 0;

      return {
        categoryId,
        categoryName: values.categoryName,
        revenue: Number(values.revenue.toFixed(2)),
        cost: Number(values.cost.toFixed(2)),
        profit: Number(profit.toFixed(2)),
        margin: Number(margin.toFixed(2)),
      };
    });

    // Sort products by margin descending
    byProduct.sort((a, b) => b.margin - a.margin);

    // Sort categories by revenue descending
    byCategory.sort((a, b) => b.revenue - a.revenue);

    // Calculate summary
    const averageMargin = byProduct.length > 0
      ? byProduct.reduce((sum, p) => sum + p.margin, 0) / byProduct.length
      : 0;

    const topMarginProduct = byProduct.length > 0 ? byProduct[0].productName : 'N/A';

    // Find top revenue product
    const productsByRevenue = [...byProduct].sort((a, b) => b.revenue - a.revenue);
    const topRevenueProduct = productsByRevenue.length > 0 ? productsByRevenue[0].productName : 'N/A';

    const summary: ProfitabilitySummary = {
      averageMargin: Number(averageMargin.toFixed(2)),
      topMarginProduct,
      topRevenueProduct,
    };

    return {
      status: 200,
      message: 'Análisis de rentabilidad generado exitosamente',
      data: { byProduct, byCategory, summary },
    };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    console.error('Error generating profitability report:', error);
    return {
      status: 500,
      message: 'Error al generar el análisis de rentabilidad',
      data: null,
    };
  }
}

/**
 * Get cash flow report showing inflows and outflows
 *
 * @param filters - Financial report filters
 * @returns ActionResponse with cash flow data
 */
export async function getCashFlowReport(
  rawFilters: FinancialReportFilters
): Promise<ActionResponse<CashFlowData>> {
  try {
    const actor = await requireActor({ roles: REPORT_ROLES });
    const filters = scopeReportFilters(actor, financialReportFiltersSchema, rawFilters);
    if (!filters) return invalidInput(REPORT_INPUT_ERROR);

    const { startDate, endDate } = filters;
    const period = determinePeriod(startDate, endDate);

    // Payments per business day of the payment and method, aggregated in the database
    const rows = await dailyPaymentsByMethod(prisma, saleScope(filters));

    let totalInflows = 0;
    const methodMap = new Map<string, number>();
    const periodMap = new Map<string, {
      inflows: number;
      outflows: number;
    }>();

    for (const row of rows) {
      totalInflows += row.amount;
      methodMap.set(row.method, (methodMap.get(row.method) || 0) + row.amount);

      const periodKey = periodOfDay(row.day, period);
      const existing = periodMap.get(periodKey) || { inflows: 0, outflows: 0 };
      periodMap.set(periodKey, {
        inflows: existing.inflows + row.amount,
        outflows: existing.outflows,
      });
    }

    const totalOutflows = 0;

    // Calculate net cash flow
    const netCashFlow = totalInflows - totalOutflows;

    // Convert method map to array
    const cashByMethod: CashByMethod[] = Array.from(methodMap.entries()).map(([method, amount]) => ({
      method,
      amount: Number(amount.toFixed(2)),
    }));

    // Sort by amount descending
    cashByMethod.sort((a, b) => b.amount - a.amount);

    const summary: CashFlowSummary = {
      cashInflows: Number(totalInflows.toFixed(2)),
      cashOutflows: Number(totalOutflows.toFixed(2)),
      netCashFlow: Number(netCashFlow.toFixed(2)),
      cashByMethod,
    };

    // Convert period map to array
    const data: CashFlowPeriodData[] = Array.from(periodMap.entries()).map(([period, values]) => {
      const net = values.inflows - values.outflows;

      return {
        period,
        inflows: Number(values.inflows.toFixed(2)),
        outflows: Number(values.outflows.toFixed(2)),
        net: Number(net.toFixed(2)),
      };
    });

    // Sort by period
    data.sort((a, b) => a.period.localeCompare(b.period));

    return {
      status: 200,
      message: 'Reporte de flujo de caja generado exitosamente',
      data: { summary, data },
    };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    console.error('Error generating cash flow report:', error);
    return {
      status: 500,
      message: 'Error al generar el reporte de flujo de caja',
      data: null,
    };
  }
}
