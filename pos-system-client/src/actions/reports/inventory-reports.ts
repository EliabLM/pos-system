'use server';

import type { z } from 'zod';
import { ActionResponse } from '@/interfaces';
import { InventoryReportFilters, TodayStockFilters } from '@/interfaces/reports';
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
  scopeReportFilters,
  inventoryReportFiltersSchema,
  todayStockFiltersSchema,
} from './reports.schemas';

const productFilters = ({ productId, categoryId, brandId }: TodayStockFilters) => ({ productId, categoryId, brandId });

async function runInventoryReport<T, I>(
  session: Promise<Actor>,
  schema: z.ZodType<I>,
  rawFilters: unknown,
  run: (actor: Actor, filters: ScopedReportFilters<I>) => Promise<T>,
  messages: { ok: string; error: string }
): Promise<ActionResponse<T>> {
  try {
    const actor = await session;
    const filters = scopeReportFilters(actor, schema, rawFilters);
    if (!filters) return invalidInput(REPORT_INPUT_ERROR);
    return { status: 200, message: messages.ok, data: await run(actor, filters) };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    console.error(`${messages.error}:`, error);
    return { status: 500, message: messages.error, data: null };
  }
}

export async function getStockStatusReport(rawFilters: TodayStockFilters = {}): Promise<ActionResponse<StockStatusReport>> {
  return runInventoryReport(
    requireActor({ roles: REPORT_ROLES }),
    todayStockFiltersSchema,
    rawFilters,
    (actor, filters) =>
      stockStatusReport(prisma, actor, { ...productFilters(filters), lowStock: filters.lowStock, outOfStock: filters.outOfStock }),
    { ok: 'Reporte de estado de inventario generado exitosamente', error: 'Error al generar el reporte de estado de inventario' }
  );
}

export async function getStockMovementsReport(rawFilters: InventoryReportFilters): Promise<ActionResponse<StockMovementsReport>> {
  return runInventoryReport(
    requireActor({ roles: REPORT_ROLES }),
    inventoryReportFiltersSchema,
    rawFilters,
    (actor, filters) =>
      movementsReport(prisma, actor, { ...filters.dateRange, storeId: filters.storeId, productId: filters.productId }),
    {
      ok: 'Reporte de movimientos de inventario generado exitosamente',
      error: 'Error al generar el reporte de movimientos de inventario',
    }
  );
}

export async function getInventoryValuationReport(rawFilters: TodayStockFilters = {}): Promise<ActionResponse<ValuationReport>> {
  return runInventoryReport(
    requireActor({ roles: REPORT_ROLES }),
    todayStockFiltersSchema,
    rawFilters,
    (actor, filters) => valuationReport(prisma, actor, productFilters(filters)),
    {
      ok: 'Reporte de valoración de inventario generado exitosamente',
      error: 'Error al generar el reporte de valoración de inventario',
    }
  );
}

export async function getInventoryRotationReport(rawFilters: InventoryReportFilters): Promise<ActionResponse<RotationReport>> {
  return runInventoryReport(
    requireActor({ roles: REPORT_ROLES }),
    inventoryReportFiltersSchema,
    rawFilters,
    (actor, filters) => rotationReport(prisma, actor, { ...productFilters(filters), ...filters.dateRange }),
    {
      ok: 'Reporte de rotación de inventario generado exitosamente',
      error: 'Error al generar el reporte de rotación de inventario',
    }
  );
}
