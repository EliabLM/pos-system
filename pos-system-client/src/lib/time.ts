export const BUSINESS_TIME_ZONE = 'America/Bogota';

export type BusinessPeriod = 'hour' | 'day' | 'week' | 'month' | 'year';

export interface BusinessDateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

const partsFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: BUSINESS_TIME_ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

const pad = (value: number, length = 2): string => String(value).padStart(length, '0');

export function getBusinessDateParts(date: Date): BusinessDateParts {
  const parts: Record<string, number> = {};
  for (const part of partsFormatter.formatToParts(date)) {
    if (part.type !== 'literal') parts[part.type] = Number(part.value);
  }
  return {
    year: parts.year,
    month: parts.month,
    day: parts.day,
    hour: parts.hour,
    minute: parts.minute,
    second: parts.second,
  };
}

function businessOffsetMs(date: Date): number {
  const p = getBusinessDateParts(date);
  const wallAsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  const truncated = date.getTime() - date.getUTCMilliseconds();
  return wallAsUtc - truncated;
}

export function businessDateTime(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  second = 0,
  ms = 0
): Date {
  const wallAsUtc = Date.UTC(year, month - 1, day, hour, minute, second, ms);
  let instant = wallAsUtc - businessOffsetMs(new Date(wallAsUtc));
  instant = wallAsUtc - businessOffsetMs(new Date(instant));
  return new Date(instant);
}

export function businessDayKey(date: Date): string {
  const p = getBusinessDateParts(date);
  return `${pad(p.year, 4)}-${pad(p.month)}-${pad(p.day)}`;
}

export function toBusinessDayKey(value: Date | string): string {
  if (typeof value === 'string') {
    if (DATE_ONLY.test(value)) return value;
    return businessDayKey(new Date(value));
  }
  return businessDayKey(value);
}

function keyToParts(key: string): [number, number, number] {
  const match = DATE_ONLY.exec(key);
  if (!match) throw new Error(`Fecha inválida: ${key}`);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

export function startOfBusinessDay(value: Date | string = new Date()): Date {
  const [y, m, d] = keyToParts(toBusinessDayKey(value));
  return businessDateTime(y, m, d);
}

export function endOfBusinessDay(value: Date | string = new Date()): Date {
  const [y, m, d] = keyToParts(toBusinessDayKey(value));
  return new Date(businessDateTime(y, m, d + 1).getTime() - 1);
}

export function startOfBusinessMonth(value: Date | string = new Date()): Date {
  const [y, m] = keyToParts(toBusinessDayKey(value));
  return businessDateTime(y, m, 1);
}

export function endOfBusinessMonth(value: Date | string = new Date()): Date {
  const [y, m] = keyToParts(toBusinessDayKey(value));
  return new Date(businessDateTime(y, m + 1, 1).getTime() - 1);
}

export function addBusinessDays(date: Date, days: number): Date {
  const p = getBusinessDateParts(date);
  return businessDateTime(
    p.year,
    p.month,
    p.day + days,
    p.hour,
    p.minute,
    p.second,
    date.getUTCMilliseconds()
  );
}

export function businessDayRange(
  start: Date | string,
  end: Date | string = start
): { gte: Date; lte: Date } {
  return { gte: startOfBusinessDay(start), lte: endOfBusinessDay(end) };
}

export function businessPeriodKey(date: Date, period: BusinessPeriod): string {
  const p = getBusinessDateParts(date);
  switch (period) {
    case 'hour':
      return `${businessDayKey(date)} ${pad(p.hour)}:00`;
    case 'week': {
      const wall = new Date(Date.UTC(p.year, p.month - 1, p.day));
      const sinceMonday = (wall.getUTCDay() + 6) % 7;
      const monday = new Date(wall.getTime() - sinceMonday * MS_PER_DAY);
      return monday.toISOString().slice(0, 10);
    }
    case 'month':
      return `${pad(p.year, 4)}-${pad(p.month)}-01`;
    case 'year':
      return `${pad(p.year, 4)}-01-01`;
    case 'day':
    default:
      return businessDayKey(date);
  }
}

export function businessDayCompact(date: Date): string {
  return businessDayKey(date).replace(/-/g, '');
}

export function formatBusinessDate(
  date: Date,
  options: Intl.DateTimeFormatOptions = { year: 'numeric', month: '2-digit', day: '2-digit' }
): string {
  return new Intl.DateTimeFormat('es-CO', { ...options, timeZone: BUSINESS_TIME_ZONE }).format(date);
}
