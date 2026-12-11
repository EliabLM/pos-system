'use server';

import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import {
  getCustomerActivityReport,
  getCustomerCohortReport,
  getCustomerRetentionReport,
  getCustomerSegmentsReport,
  getCustomerSummaryReport,
  getTopCustomersReport,
  type CustomerSegmentRow,
} from '@pos/core/customer-reports';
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
import { actorErrorResponse, requireActor, type Actor } from '@/lib/auth/actor';
import { invalidInput } from '../common.schemas';
import {
  REPORT_INPUT_ERROR,
  REPORT_ROLES,
  ScopedReportFilters,
  CustomerReportInput,
  scopeReportFilters,
  customerReportFiltersSchema,
} from './reports.schemas';

/**
 * Customer reports (#361): the numbers come from `@pos/core/customer-reports`,
 * the same functions the API calls, so the web and the API give the same report.
 * Here: the session, the filters of the web and the response.
 */

type CustomerReportRun<T> = (
  actor: Actor,
  filters: ScopedReportFilters<CustomerReportInput>
) => Promise<T>;

/** The core filters of a web report. */
const coreFilters = (filters: ScopedReportFilters<CustomerReportInput>) => ({
  startDate: filters.dateRange.startDate,
  endDate: filters.dateRange.endDate,
  storeId: filters.storeId,
  customerId: filters.customerId,
  city: filters.city,
  department: filters.department,
  minPurchases: filters.minPurchases,
});

/**
 * Runs a report for the actor each action asks for: the action calls
 * `requireActor` itself, before any await, so the tenant reaches the queries.
 */
async function runCustomerReport<T>(
  session: Promise<Actor>,
  rawFilters: CustomerReportFilters,
  run: CustomerReportRun<T>,
  messages: { ok: string; error: string }
): Promise<ActionResponse<T>> {
  try {
    const actor = await session;
    const filters = scopeReportFilters(actor, customerReportFiltersSchema, rawFilters);
    if (!filters) return invalidInput(REPORT_INPUT_ERROR);
    return { status: 200, message: messages.ok, data: await run(actor, filters) };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    console.error(`${messages.error}:`, error);
    return { status: 500, message: messages.error, data: null };
  }
}

/** Customer counts and what they bought. */
export async function getCustomerSummary(rawFilters: CustomerReportFilters): Promise<ActionResponse<CustomerSummary>> {
  return runCustomerReport(
    requireActor({ roles: REPORT_ROLES }),
    rawFilters,
    (actor, filters) => getCustomerSummaryReport(prisma, actor, coreFilters(filters)),
    { ok: 'Resumen de clientes generado exitosamente', error: 'Error al generar el resumen de clientes' }
  );
}

/** The customers who spent the most. */
export async function getTopCustomers(rawFilters: CustomerReportFilters): Promise<ActionResponse<TopCustomerData[]>> {
  return runCustomerReport(
    requireActor({ roles: REPORT_ROLES }),
    rawFilters,
    async (actor, filters) => {
      const rows = await getTopCustomersReport(prisma, actor, coreFilters(filters));
      return rows.map((row) => ({ ...row, email: row.email ?? undefined }));
    },
    { ok: 'Mejores clientes obtenidos exitosamente', error: 'Error al obtener los mejores clientes' }
  );
}

/** Customers by level of spending. */
export async function getCustomerSegments(
  rawFilters: CustomerReportFilters
): Promise<ActionResponse<CustomerSegmentRow[]>> {
  return runCustomerReport(
    requireActor({ roles: REPORT_ROLES }),
    rawFilters,
    (actor, filters) => getCustomerSegmentsReport(prisma, actor, coreFilters(filters)),
    { ok: 'Segmentos de clientes obtenidos exitosamente', error: 'Error al obtener los segmentos de clientes' }
  );
}

/** Active, inactive, new and returning customers. */
export async function getCustomerRetention(
  rawFilters: CustomerReportFilters
): Promise<ActionResponse<CustomerRetentionData>> {
  return runCustomerReport(
    requireActor({ roles: REPORT_ROLES }),
    rawFilters,
    (actor, filters) => getCustomerRetentionReport(prisma, actor, coreFilters(filters)),
    { ok: 'Análisis de retención obtenido exitosamente', error: 'Error al obtener el análisis de retención' }
  );
}

/** Monthly retention of the customers by the month of their first purchase. */
export async function getCohortAnalysis(rawFilters: CustomerReportFilters): Promise<ActionResponse<CohortData[]>> {
  return runCustomerReport(
    requireActor({ roles: REPORT_ROLES }),
    rawFilters,
    async (actor, filters) => {
      const cohorts = await getCustomerCohortReport(prisma, actor, { storeId: filters.storeId });
      return cohorts.map((cohort) => ({
        ...cohort,
        retentionByMonth: cohort.retentionByMonth.map((row) => {
          const [year, month] = row.calendarMonth.split('-').map(Number);
          return { ...row, monthLabel: format(new Date(year, month - 1, 1), 'MMM yyyy', { locale: es }) };
        }),
      }));
    },
    { ok: 'Análisis de cohortes obtenido exitosamente', error: 'Error al obtener el análisis de cohortes' }
  );
}

/** Customers by how long ago they last bought. */
export async function getCustomerActivitySegments(
  rawFilters: CustomerReportFilters
): Promise<ActionResponse<CustomerActivitySegment[]>> {
  return runCustomerReport(
    requireActor({ roles: REPORT_ROLES }),
    rawFilters,
    (actor, filters) => getCustomerActivityReport(prisma, actor, coreFilters(filters)),
    { ok: 'Segmentos de actividad obtenidos exitosamente', error: 'Error al obtener los segmentos de actividad' }
  );
}
