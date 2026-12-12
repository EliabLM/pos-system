import { z } from 'zod';
import { validate } from '../shared/infra/http/validate.js';

export const MIN_REPORT_YEAR = 2000;
export const MAX_REPORT_YEAR = 2100;
export const MAX_REPORT_SPAN_DAYS = 366;

export const businessDay = z.iso
  .date('Usa el formato AAAA-MM-DD')
  .refine(
    (day) => Number(day.slice(0, 4)) >= MIN_REPORT_YEAR && Number(day.slice(0, 4)) <= MAX_REPORT_YEAR,
    `Usa una fecha entre ${MIN_REPORT_YEAR} y ${MAX_REPORT_YEAR}`,
  );

export const reportQuery = z.object({
  from: businessDay.describe('Desde este día, incluido (AAAA-MM-DD, hora de Colombia)'),
  to: businessDay.describe('Hasta este día, incluido (AAAA-MM-DD, hora de Colombia)'),
  storeId: z.uuid().optional().describe('Solo las ventas de esta tienda'),
});

export const REVERSED_RANGE_MESSAGE = 'La fecha inicial no puede ser posterior a la final';
export const LONG_RANGE_MESSAGE = `El rango no puede pasar de ${MAX_REPORT_SPAN_DAYS} días: pide el reporte por partes`;

const DAY_MS = 24 * 60 * 60 * 1000;
const daysBetween = (from: string, to: string) =>
  (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS;

export function readReportQuery<Query extends z.ZodObject<Pick<typeof reportQuery.shape, 'from' | 'to'>>>(
  query: Query,
  input: unknown,
): z.output<Query> {
  return validate(
    query
      .refine((value: { from: string; to: string }) => value.from <= value.to, {
        message: REVERSED_RANGE_MESSAGE,
        path: ['from'],
      })
      .refine((value: { from: string; to: string }) => daysBetween(value.from, value.to) <= MAX_REPORT_SPAN_DAYS, {
        message: LONG_RANGE_MESSAGE,
        path: ['to'],
      }),
    input,
  );
}

export const reportRange = ({ from, to, storeId }: z.output<typeof reportQuery>) => ({
  startDate: from,
  endDate: to,
  storeId,
});
