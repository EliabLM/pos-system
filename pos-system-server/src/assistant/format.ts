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

const bogotaDate = new Intl.DateTimeFormat('es-CO', {
  timeZone: 'America/Bogota',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});
const bogotaHour = new Intl.DateTimeFormat('es-CO', { timeZone: 'America/Bogota', hour: 'numeric', minute: '2-digit' });

const plainSpaces = (text: string) => text.replace(/[\u00a0\u202f]/g, ' ');

export const cop = (amount: number): string => `${amount < 0 ? '-' : ''}$${pesos.format(Math.abs(amount))}`;

export const bogota = (date: Date): string => plainSpaces(bogotaTime.format(date));

export const bogotaDay = (date: Date): string => plainSpaces(bogotaDate.format(date));

export const bogotaClock = (date: Date): string => plainSpaces(bogotaHour.format(date));

export const bogotaIso = (date: Date): string =>
  `${new Date(date.getTime() - BOGOTA_OFFSET_MS).toISOString().slice(0, 19)}-05:00`;
