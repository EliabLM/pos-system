import type { DateRangeFilter } from '@/interfaces/reports';
import {
  addBusinessDays,
  businessDayKey,
  endOfBusinessDay,
  startOfBusinessDay,
  startOfBusinessMonth,
} from '@/lib/time';

export interface RangeDays {
  from: string;
  to: string;
}

export type RangeErrors = Partial<Record<keyof RangeDays, string>>;

const FIRST_DAY = '2000-01-01';

export const todayKey = (now: Date = new Date()): string => businessDayKey(now);

const shiftDay = (day: string, days: number): string =>
  businessDayKey(addBusinessDays(startOfBusinessDay(day), days));

const lastDays = (count: number) => (today: string): RangeDays => ({
  from: shiftDay(today, 1 - count),
  to: today,
});

const monthStart = (today: string): string => businessDayKey(startOfBusinessMonth(today));

export const RANGE_PRESETS: readonly { label: string; days: (today: string) => RangeDays }[] = [
  { label: 'Hoy', days: lastDays(1) },
  { label: 'Últimos 7 días', days: lastDays(7) },
  { label: 'Últimos 30 días', days: lastDays(30) },
  { label: 'Este mes', days: (today) => ({ from: monthStart(today), to: today }) },
  {
    label: 'Mes pasado',
    days: (today) => {
      const to = shiftDay(monthStart(today), -1);
      return { from: monthStart(to), to };
    },
  },
];

export const matchingPresets = ({ from, to }: RangeDays, today: string): string[] =>
  RANGE_PRESETS.filter(({ days }) => {
    const preset = days(today);
    return preset.from === from && preset.to === to;
  }).map(({ label }) => label);

export function rangeErrors({ from, to }: RangeDays, today: string): RangeErrors {
  const errors: RangeErrors = {};
  if (!from) errors.from = 'Elige la fecha inicial';
  else if (from < FIRST_DAY) errors.from = 'Escribe una fecha válida';

  if (!to) errors.to = 'Elige la fecha final';
  else if (to < FIRST_DAY) errors.to = 'Escribe una fecha válida';
  else if (to > today) errors.to = 'No puede ser posterior a hoy';
  else if (!errors.from && to < from) errors.to = 'No puede ser anterior a la fecha inicial';
  return errors;
}

export const daysToRange = ({ from, to }: RangeDays): DateRangeFilter => ({
  startDate: startOfBusinessDay(from),
  endDate: endOfBusinessDay(to),
});

export const rangeDays = ({ startDate, endDate }: DateRangeFilter): RangeDays => ({
  from: businessDayKey(startDate),
  to: businessDayKey(endDate),
});
