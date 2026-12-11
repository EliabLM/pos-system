import { z } from 'zod';
import { validate } from '../shared/infra/http/validate.js';

/**
 * The filters every report of `/api/v1/reports` takes (#359): a range of
 * business days of Colombia, both included, and optionally one store. A report
 * adds its own with `reportQuery.extend()`; reading them with `readReportQuery`
 * checks the range too.
 */
const businessDay = z.iso.date('Usa el formato AAAA-MM-DD');

export const reportQuery = z.object({
  from: businessDay.describe('Desde este día, incluido (AAAA-MM-DD, hora de Colombia)'),
  to: businessDay.describe('Hasta este día, incluido (AAAA-MM-DD, hora de Colombia)'),
  storeId: z.uuid().optional().describe('Solo las ventas de esta tienda'),
});

export const REVERSED_RANGE_MESSAGE = 'La fecha inicial no puede ser posterior a la final';

/** The query of a report, with `from` no later than `to`; a 422 otherwise. */
export function readReportQuery<Query extends z.ZodObject<typeof reportQuery.shape>>(
  query: Query,
  input: unknown,
): z.output<Query> {
  return validate(
    query.refine((value: { from: string; to: string }) => value.from <= value.to, {
      message: REVERSED_RANGE_MESSAGE,
      path: ['from'],
    }),
    input,
  );
}

/** The report filters of the core, from the query. */
export const reportRange = ({ from, to, storeId }: z.output<typeof reportQuery>) => ({
  startDate: from,
  endDate: to,
  storeId,
});
