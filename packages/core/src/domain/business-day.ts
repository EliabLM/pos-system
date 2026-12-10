/**
 * The instants of a business day (`YYYY-MM-DD`) for `gte`/`lt` filters. POS
 * Ágil runs only in Colombia: America/Bogota is UTC-5 all year, so the offset
 * is fixed (the web has the rest of the business time helpers in `lib/time`).
 */
export function businessDayBounds(day: string): { gte: Date; lt: Date } {
  const gte = new Date(`${day}T00:00:00.000-05:00`);
  return { gte, lt: new Date(gte.getTime() + 24 * 60 * 60 * 1000) };
}

/** The business day (`YYYY-MM-DD`, America/Bogota, UTC-5 all year) of an instant. */
export function businessDayKey(date: Date): string {
  return new Date(date.getTime() - 5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}
