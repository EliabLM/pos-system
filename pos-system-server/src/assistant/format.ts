/**
 * How the assistant reads amounts and times (#331): pesos colombianos and the
 * hour of Bogotá, so the person never converts anything. Colombia is UTC-5 all
 * year (see `@pos/core/business-day`).
 */
const BOGOTA_OFFSET_MS = 5 * 60 * 60 * 1000;

const pesos = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 2, minimumFractionDigits: 0 });
const bogotaTime = new Intl.DateTimeFormat('es-CO', {
  timeZone: 'America/Bogota',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

/** `$150.000` (negative: `-$2.000`). */
export const cop = (amount: number): string => `${amount < 0 ? '-' : ''}$${pesos.format(Math.abs(amount))}`;

/** `10 dic 2026, 8:30 a. m.`, in Bogotá. */
export const bogota = (date: Date): string => bogotaTime.format(date).replace(/ | /g, ' ');

/** ISO 8601 with the offset of Bogotá: `2026-12-10T08:30:00-05:00`. */
export const bogotaIso = (date: Date): string =>
  `${new Date(date.getTime() - BOGOTA_OFFSET_MS).toISOString().slice(0, 19)}-05:00`;
