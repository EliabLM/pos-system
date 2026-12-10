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
