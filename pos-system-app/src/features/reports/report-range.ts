export interface ReportDays {
  from: string;
  to: string;
}

export type Preset = 'today' | 'week' | 'month' | 'last-month';

export const PRESETS: readonly { value: Preset; label: string }[] = [
  { value: 'today', label: 'Hoy' },
  { value: 'week', label: '7 días' },
  { value: 'month', label: 'Este mes' },
  { value: 'last-month', label: 'Mes pasado' },
];

export type Period = Preset | ReportDays | { lastDays: number } | { lastMonths: number };

export const FIRST_MONTH = '2000-01';
const MAX_SPAN_DAYS = 366;
const DAY_MS = 86_400_000;
const COLOMBIA_OFFSET_MS = 5 * 3_600_000;

const MONTHS = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];

const utc = (day: string) => Date.parse(`${day}T00:00:00Z`);
const toKey = (time: number) => new Date(time).toISOString().slice(0, 10);
const addDays = (day: string, days: number) => toKey(utc(day) + days * DAY_MS);
const firstOf = (day: string) => `${day.slice(0, 7)}-01`;

export const todayKey = (now: Date = new Date()): string => toKey(now.getTime() - COLOMBIA_OFFSET_MS);

export function presetDays(preset: Preset, today: string): ReportDays {
  switch (preset) {
    case 'today':
      return { from: today, to: today };
    case 'week':
      return { from: addDays(today, -6), to: today };
    case 'month':
      return { from: firstOf(today), to: today };
    case 'last-month': {
      const to = addDays(firstOf(today), -1);
      return { from: firstOf(to), to };
    }
  }
}

function monthsBefore(day: string, months: number): string {
  const date = new Date(utc(day));
  date.setUTCMonth(date.getUTCMonth() - months);
  if (date.getUTCDate() !== Number(day.slice(8, 10))) date.setUTCDate(0);
  return toKey(date.getTime());
}

export function periodDays(period: Period, today: string): ReportDays {
  if (typeof period === 'string') return presetDays(period, today);
  if ('lastDays' in period) return { from: addDays(today, -period.lastDays), to: today };
  return 'lastMonths' in period ? { from: monthsBefore(today, period.lastMonths), to: today } : period;
}

const monthName = (day: string) => MONTHS[Number(day.slice(5, 7)) - 1] ?? '';
export const monthLabel = (month: string) => `${monthName(month).slice(0, 3)} ${month.slice(0, 4)}`;
const dayOfMonth = (day: string) => String(Number(day.slice(8, 10)));

export const shortDay = (day: string) => `${dayOfMonth(day)} ${monthName(day).slice(0, 3)}`;
export const dayLabel = (day: string) => `${shortDay(day)} ${day.slice(0, 4)}`;

export function monthTitle(month: string): string {
  const name = monthName(month);
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${month.slice(0, 4)}`;
}

export function readRange({ from, to }: ReportDays, separator = ' – '): string {
  if (from === to) return shortDay(to);
  if (from.slice(0, 7) === to.slice(0, 7)) return `${dayOfMonth(from)}${separator}${shortDay(to)}`;
  if (from.slice(0, 4) === to.slice(0, 4)) return `${shortDay(from)}${separator}${shortDay(to)}`;
  return `${dayLabel(from)}${separator}${dayLabel(to)}`;
}

export const rangeLabel = (days: ReportDays): string =>
  days.from.slice(0, 4) === days.to.slice(0, 4) ? `${readRange(days)} ${days.to.slice(0, 4)}` : readRange(days);

const spanOf = ({ from, to }: ReportDays) => (utc(to) - utc(from)) / DAY_MS;

export function periodLabel(period: string, days: ReportDays): string {
  const span = spanOf(days);
  if (span <= 7) return shortDay(period);
  if (span <= 60) {
    const end = addDays(period, 6);
    return readRange({ from: period < days.from ? days.from : period, to: end > days.to ? days.to : end }, '–');
  }
  if (span > 365) return period.slice(0, 4);
  const month = monthName(period).slice(0, 3);
  return days.from.slice(0, 4) === days.to.slice(0, 4) ? month : `${month} ${period.slice(0, 4)}`;
}

export const rangeProblem = ({ from, to }: ReportDays): string | null =>
  spanOf({ from, to }) > MAX_SPAN_DAYS
    ? `Un reporte lee como máximo ${MAX_SPAN_DAYS} días. Escoge un rango más corto.`
    : null;

export function shiftMonth(month: string, step: 1 | -1): string {
  const date = new Date(`${month}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + step);
  return date.toISOString().slice(0, 7);
}

export function monthGrid(month: string): string[] {
  const first = `${month}-01`;
  const last = addDays(`${shiftMonth(month, 1)}-01`, -1);
  const weekday = (day: string) => (new Date(utc(day)).getUTCDay() + 6) % 7;
  const start = addDays(first, -weekday(first));
  const end = addDays(last, 6 - weekday(last));
  return Array.from({ length: (utc(end) - utc(start)) / DAY_MS + 1 }, (_, index) => addDays(start, index));
}
