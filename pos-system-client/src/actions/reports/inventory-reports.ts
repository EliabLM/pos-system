'use server';

import { ActionResponse } from '@/interfaces';
import { InventoryReportFilters } from '@/interfaces/reports';
import {
  getInventoryRotationReport as rotationReport,
  getInventoryValuationReport as valuationReport,
  getStockMovementsReport as movementsReport,
  getStockStatusReport as stockStatusReport,
  type RotationReport,
  type StockMovementsReport,
  type StockStatusReport,
  type ValuationReport,
} from '@pos/core/inventory-reports';
import { prisma } from '../utils';
import { actorErrorResponse, requireActor, type Actor } from '@/lib/auth/actor';
import { invalidInput } from '../common.schemas';
import {
  REPORT_INPUT_ERROR,
  REPORT_ROLES,
  ScopedReportFilters,
  InventoryReportInput,
  scopeReportFilters,
  inventoryReportFiltersSchema,
} from './reports.schemas';

/**
 * Inventory reports (#360): the numbers come from `@pos/core/inventory-reports`,
 * the same functions the API calls, so the web and the API give the same report.
 * Here: the session, the filters of the web and the response.
 */

type Filters = ScopedReportFilters<InventoryReportInput>;

/** The product filters of a web report. Products are not per store. */
const productFilters = ({ productId, categoryId, brandId }: Filters) => ({ productId, categoryId, brandId });

/**
 * Runs a report for the actor each action asks for: the action calls
 * `requireActor` itself, before any await, so the tenant reaches the queries.
 */
async function runInventoryReport<T>(
  session: Promise<Actor>,
  rawFilters: InventoryReportFilters,
  run: (actor: Actor, filters: Filters) => Promise<T>,
  messages: { ok: string; error: string }
): Promise<ActionResponse<T>> {
  try {
    const actor = await session;
    const filters = scopeReportFilters(actor, inventoryReportFiltersSchema, rawFilters);
    if (!filters) return invalidInput(REPORT_INPUT_ERROR);
    return { status: 200, message: messages.ok, data: await run(actor, filters) };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    console.error(`${messages.error}:`, error);
    return { status: 500, message: messages.error, data: null };
  }
}

/** Today's stock levels and alerts. */
export async function getStockStatusReport(rawFilters: InventoryReportFilters): Promise<ActionResponse<StockStatusReport>> {
  return runInventoryReport(
    requireActor({ roles: REPORT_ROLES }),
    rawFilters,
    (actor, filters) =>
      stockStatusReport(prisma, actor, { ...productFilters(filters), lowStock: filters.lowStock, outOfStock: filters.outOfStock }),
    { ok: 'Reporte de estado de inventario generado exitosamente', error: 'Error al generar el reporte de estado de inventario' }
  );
}

/** Stock movements of the range. */
export async function getStockMovementsReport(rawFilters: InventoryReportFilters): Promise<ActionResponse<StockMovementsReport>> {
  return runInventoryReport(
    requireActor({ roles: REPORT_ROLES }),
    rawFilters,
    (actor, filters) =>
      movementsReport(prisma, actor, { ...filters.dateRange, storeId: filters.storeId, productId: filters.productId }),
    {
      ok: 'Reporte de movimientos de inventario generado exitosamente',
      error: 'Error al generar el reporte de movimientos de inventario',
    }
  );
}

/** What the stock is worth, by category and brand. */
export async function getInventoryValuationReport(rawFilters: InventoryReportFilters): Promise<ActionResponse<ValuationReport>> {
  return runInventoryReport(
    requireActor({ roles: REPORT_ROLES }),
    rawFilters,
    (actor, filters) => valuationReport(prisma, actor, productFilters(filters)),
    {
      ok: 'Reporte de valoración de inventario generado exitosamente',
      error: 'Error al generar el reporte de valoración de inventario',
    }
  );
}

/** How fast each product sells, with its ABC class. */
export async function getInventoryRotationReport(rawFilters: InventoryReportFilters): Promise<ActionResponse<RotationReport>> {
  return runInventoryReport(
    requireActor({ roles: REPORT_ROLES }),
    rawFilters,
    (actor, filters) => rotationReport(prisma, actor, { ...productFilters(filters), ...filters.dateRange }),
    {
      ok: 'Reporte de rotación de inventario generado exitosamente',
      error: 'Error al generar el reporte de rotación de inventario',
    }
  );
}
