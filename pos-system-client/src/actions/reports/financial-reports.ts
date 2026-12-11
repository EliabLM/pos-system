'use server';

import { ActionResponse } from '@/interfaces';
import {
  getCashFlowReport as cashFlowReport,
  getProfitLossReport as profitLossReport,
  getProfitabilityReport as profitabilityReport,
  type CashFlowReport,
  type ProfitLossReport,
  type ProfitabilityReport,
} from '@pos/core/financial-reports';
import { prisma } from '../utils';
import { actorErrorResponse, requireActor, type Actor } from '@/lib/auth/actor';
import { invalidInput } from '../common.schemas';
import {
  REPORT_INPUT_ERROR,
  REPORT_ROLES,
  ScopedReportFilters,
  FinancialReportInput,
  scopeReportFilters,
  financialReportFiltersSchema,
} from './reports.schemas';

/**
 * Financial reports (#360): the numbers come from `@pos/core/financial-reports`,
 * the same functions the API calls, so the web and the API give the same report.
 * Here: the session, the filters of the web and the response.
 */

export interface FinancialReportFilters {
  storeId?: string;
  startDate: string;
  endDate: string;
  compareWithPrevious?: boolean;
}

export type ProfitLossData = ProfitLossReport;
export type ProfitabilityData = ProfitabilityReport;
export type CashFlowData = CashFlowReport;

/**
 * Runs a report for the actor each action asks for: the action calls
 * `requireActor` itself, before any await, so the tenant reaches the queries.
 */
async function runFinancialReport<T>(
  session: Promise<Actor>,
  rawFilters: FinancialReportFilters,
  run: (actor: Actor, filters: ScopedReportFilters<FinancialReportInput>) => Promise<T>,
  messages: { ok: string; error: string }
): Promise<ActionResponse<T>> {
  try {
    const actor = await session;
    const filters = scopeReportFilters(actor, financialReportFiltersSchema, rawFilters);
    if (!filters) return invalidInput(REPORT_INPUT_ERROR);
    return { status: 200, message: messages.ok, data: await run(actor, filters) };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    console.error(`${messages.error}:`, error);
    return { status: 500, message: messages.error, data: null };
  }
}

/** Profit and loss: revenue, cost of what was sold and margins. */
export async function getProfitLossReport(rawFilters: FinancialReportFilters): Promise<ActionResponse<ProfitLossData>> {
  return runFinancialReport(
    requireActor({ roles: REPORT_ROLES }),
    rawFilters,
    (actor, filters) => profitLossReport(prisma, actor, filters),
    { ok: 'Reporte de Ganancia y Pérdida generado exitosamente', error: 'Error al generar el reporte de Ganancia y Pérdida' }
  );
}

/** Profitability per product and category. */
export async function getProfitabilityReport(rawFilters: FinancialReportFilters): Promise<ActionResponse<ProfitabilityData>> {
  return runFinancialReport(
    requireActor({ roles: REPORT_ROLES }),
    rawFilters,
    (actor, filters) => profitabilityReport(prisma, actor, filters),
    { ok: 'Análisis de rentabilidad generado exitosamente', error: 'Error al generar el análisis de rentabilidad' }
  );
}

/** Cash flow: what was collected, per period and payment method. */
export async function getCashFlowReport(rawFilters: FinancialReportFilters): Promise<ActionResponse<CashFlowData>> {
  return runFinancialReport(
    requireActor({ roles: REPORT_ROLES }),
    rawFilters,
    (actor, filters) => cashFlowReport(prisma, actor, filters),
    { ok: 'Reporte de flujo de caja generado exitosamente', error: 'Error al generar el reporte de flujo de caja' }
  );
}
