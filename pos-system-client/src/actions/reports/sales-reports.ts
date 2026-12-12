'use server';

import { ActionResponse } from '@/interfaces';
import { SalesReportFilters } from '@/interfaces/reports';
import {
  getDetailedSalesReport,
  getSalesByCategoryReport,
  getSalesByPaymentMethodReport,
  getSalesByProductReport,
  getSalesBySellerReport,
  type CategorySalesReportRow,
  type DetailedSalesReport,
  type PaymentMethodSalesReportRow,
  type ProductSalesReportRow,
  type SellerSalesReportRow,
} from '@pos/core/sales-reports';
import { prisma } from '../utils';
import { actorErrorResponse, requireActor, type Actor } from '@/lib/auth/actor';
import { invalidInput } from '../common.schemas';
import {
  REPORT_INPUT_ERROR,
  REPORT_ROLES,
  ScopedReportFilters,
  SalesReportInput,
  scopeReportFilters,
  salesReportFiltersSchema,
} from './reports.schemas';

type SalesReportRun<T> = (
  actor: Actor,
  filters: ScopedReportFilters<SalesReportInput>
) => Promise<T>;

const coreFilters = (filters: ScopedReportFilters<SalesReportInput>) => ({
  startDate: filters.dateRange.startDate,
  endDate: filters.dateRange.endDate,
  storeId: filters.storeId,
  customerId: filters.customerId,
  sellerId: filters.sellerId,
});

async function runSalesReport<T>(
  session: Promise<Actor>,
  rawFilters: SalesReportFilters,
  run: SalesReportRun<T>,
  messages: { ok: string; error: string }
): Promise<ActionResponse<T>> {
  try {
    const actor = await session;
    const filters = scopeReportFilters(actor, salesReportFiltersSchema, rawFilters);
    if (!filters) return invalidInput(REPORT_INPUT_ERROR);
    return { status: 200, message: messages.ok, data: await run(actor, filters) };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    console.error(`${messages.error}:`, error);
    return { status: 500, message: messages.error, data: null };
  }
}

export async function getSalesReport(rawFilters: SalesReportFilters): Promise<ActionResponse<DetailedSalesReport>> {
  return runSalesReport(
    requireActor({ roles: REPORT_ROLES }),
    rawFilters,
    (actor, filters) => getDetailedSalesReport(prisma, actor, { ...coreFilters(filters), period: filters.period }),
    { ok: 'Reporte de ventas generado exitosamente', error: 'Error al generar el reporte de ventas' }
  );
}

export async function getSalesByProduct(rawFilters: SalesReportFilters): Promise<ActionResponse<ProductSalesReportRow[]>> {
  return runSalesReport(requireActor({ roles: REPORT_ROLES }), rawFilters, (actor, filters) => getSalesByProductReport(prisma, actor, coreFilters(filters)), {
    ok: 'Ventas por producto obtenidas exitosamente',
    error: 'Error al obtener ventas por producto',
  });
}

export async function getSalesByCategory(rawFilters: SalesReportFilters): Promise<ActionResponse<CategorySalesReportRow[]>> {
  return runSalesReport(
    requireActor({ roles: REPORT_ROLES }),
    rawFilters,
    (actor, filters) => getSalesByCategoryReport(prisma, actor, { ...coreFilters(filters), categoryId: filters.categoryId }),
    { ok: 'Ventas por categoría obtenidas exitosamente', error: 'Error al obtener ventas por categoría' }
  );
}

export async function getSalesByPayment(
  rawFilters: SalesReportFilters
): Promise<ActionResponse<PaymentMethodSalesReportRow[]>> {
  return runSalesReport(
    requireActor({ roles: REPORT_ROLES }),
    rawFilters,
    (actor, filters) =>
      getSalesByPaymentMethodReport(prisma, actor, { ...coreFilters(filters), paymentMethodId: filters.paymentMethodId }),
    { ok: 'Ventas por método de pago obtenidas exitosamente', error: 'Error al obtener ventas por método de pago' }
  );
}

export async function getSalesBySeller(rawFilters: SalesReportFilters): Promise<ActionResponse<SellerSalesReportRow[]>> {
  return runSalesReport(requireActor({ roles: REPORT_ROLES }), rawFilters, (actor, filters) => getSalesBySellerReport(prisma, actor, coreFilters(filters)), {
    ok: 'Ventas por vendedor obtenidas exitosamente',
    error: 'Error al obtener ventas por vendedor',
  });
}
