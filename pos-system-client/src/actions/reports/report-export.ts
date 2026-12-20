'use server';

import { z } from 'zod';
import type { ExcelReport } from '@pos/core/report-export';
import { exportReport } from '@pos/core/report-exports';
import { ActionResponse } from '@/interfaces';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { EXPORT_NOT_RECORDED_MESSAGE } from '@/lib/export/recorded-export';
import { toBusinessDayKey } from '@/lib/time';
import { prisma } from '../utils';
import { businessDateInput, idSchema, invalidInput } from '../common.schemas';
import { ruleResponse } from '../transaction-errors';
import { REPORT_ROLES } from './reports.schemas';

export interface ReportExportInput {
  report: ExcelReport;
  storeId?: string | undefined;
  startDate?: Date | string | undefined;
  endDate?: Date | string | undefined;
  period?: 'day' | 'week' | 'month' | 'year' | undefined;
}

const reportExportSchema = z.object({
  report: z.string().max(60),
  storeId: idSchema.optional(),
  startDate: businessDateInput.optional(),
  endDate: businessDateInput.optional(),
  period: z.enum(['day', 'week', 'month', 'year']).optional(),
});

export async function recordReportExport(input: ReportExportInput): Promise<ActionResponse<{ report: string }>> {
  try {
    const actor = await requireActor({ roles: REPORT_ROLES });
    const parsed = reportExportSchema.safeParse(input);
    if (!parsed.success) return invalidInput('Filtros del reporte inválidos');
    const { report, storeId, startDate, endDate, period } = parsed.data;
    const filters = {
      ...(startDate !== undefined ? { from: toBusinessDayKey(startDate) } : {}),
      ...(endDate !== undefined ? { to: toBusinessDayKey(endDate) } : {}),
      ...(storeId !== undefined ? { storeId } : {}),
      ...(period !== undefined ? { period } : {}),
    };
    const data = await exportReport(prisma, actor, { report, filters }, () => ({ report }));
    return { status: 201, message: 'Exportación registrada en la Bitácora', data };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    const rule = ruleResponse(error);
    if (rule) return rule;
    console.error('Error registrando la exportación:', error);
    return { status: 500, message: EXPORT_NOT_RECORDED_MESSAGE, data: null };
  }
}
