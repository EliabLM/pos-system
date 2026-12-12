const OFFSET_MS = 5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export function businessDayStart(day: string): Date {
  return new Date(`${day}T00:00:00.000-05:00`);
}

export function businessDayBounds(day: string): { gte: Date; lt: Date } {
  const gte = businessDayStart(day);
  return { gte, lt: new Date(gte.getTime() + DAY_MS) };
}

export function businessDayKey(date: Date): string {
  return new Date(date.getTime() - OFFSET_MS).toISOString().slice(0, 10);
}

export function addDaysToBusinessDay(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00.000Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

export const BUSINESS_TIME_ZONE = 'America/Bogota';

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export function isBusinessDay(value: string): boolean {
  return DATE_ONLY.test(value);
}

export function toBusinessDay(value: Date | string): string {
  if (typeof value === 'string' && DATE_ONLY.test(value)) return value;
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) throw new RangeError(`Fecha inválida: ${String(value)}`);
  return businessDayKey(date);
}

export type BusinessPeriod = 'day' | 'week' | 'month' | 'year';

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
