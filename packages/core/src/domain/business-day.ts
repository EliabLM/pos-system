/**
 * Business days (`YYYY-MM-DD`). POS Ágil runs only in Colombia: America/Bogota
 * is UTC-5 all year, so the offset is fixed (the web has the rest of the
 * business time helpers in `lib/time`).
 */
const OFFSET_MS = 5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The instant a business day (`YYYY-MM-DD`) starts. */
export function businessDayStart(day: string): Date {
  return new Date(`${day}T00:00:00.000-05:00`);
}

/** The instants of a business day (`YYYY-MM-DD`) for `gte`/`lt` filters. */
export function businessDayBounds(day: string): { gte: Date; lt: Date } {
  const gte = businessDayStart(day);
  return { gte, lt: new Date(gte.getTime() + DAY_MS) };
}

/** The business day (`YYYY-MM-DD`, America/Bogota, UTC-5 all year) of an instant. */
export function businessDayKey(date: Date): string {
  return new Date(date.getTime() - OFFSET_MS).toISOString().slice(0, 10);
}

/** The business day `days` after `day` (`YYYY-MM-DD`); negative goes back. */
export function addDaysToBusinessDay(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00.000Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** The business time zone, for SQL (`AT TIME ZONE`). */
export const BUSINESS_TIME_ZONE = 'America/Bogota';

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** Whether a string is a business day as written (`YYYY-MM-DD`), not an instant. */
export function isBusinessDay(value: string): boolean {
  return DATE_ONLY.test(value);
}

/**
 * The business day of a report boundary: a `YYYY-MM-DD` string is that day as
 * written; anything else is an instant, whose business day is used.
 */
export function toBusinessDay(value: Date | string): string {
  if (typeof value === 'string' && DATE_ONLY.test(value)) return value;
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) throw new RangeError(`Fecha inválida: ${String(value)}`);
  return businessDayKey(date);
}

export type BusinessPeriod = 'day' | 'week' | 'month' | 'year';

/**
 * The first business day (`YYYY-MM-DD`) of the period that contains `day`: the
 * day itself, the Monday of its week, the 1st of its month or January 1st.
 */
export function businessPeriodStart(day: string, period: BusinessPeriod): string {
  switch (period) {
    case 'week': {
      const date = new Date(`${day}T00:00:00.000Z`);
      const sinceMonday = (date.getUTCDay() + 6) % 7;
      return new Date(date.getTime() - sinceMonday * DAY_MS).toISOString().slice(0, 10);
    }
    case 'month':
      return `${day.slice(0, 7)}-01`;
    case 'year':
      return `${day.slice(0, 4)}-01-01`;
    case 'day':
      return day;
  }
}
