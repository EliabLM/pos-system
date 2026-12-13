import type { PeriodValue } from '@/components/dashboard';

const BUCKET_KEY = /^(\d{4})-(\d{2})-(\d{2})(?: (\d{2}):00)?$/;

const HOUR: Intl.DateTimeFormatOptions = { hour: 'numeric' };

const AXIS: Record<PeriodValue, Intl.DateTimeFormatOptions> = {
  day: HOUR,
  week: { day: 'numeric', month: 'short' },
  month: { day: 'numeric', month: 'short' },
  year: { month: 'short', year: 'numeric' },
};

const DETAIL: Record<PeriodValue, Intl.DateTimeFormatOptions> = {
  day: { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' },
  week: { weekday: 'long', day: 'numeric', month: 'long' },
  month: { weekday: 'long', day: 'numeric', month: 'long' },
  year: { month: 'long', year: 'numeric' },
};

function format(key: string, options: Intl.DateTimeFormatOptions): string {
  const match = BUCKET_KEY.exec(key);
  if (!match) return key;
  const [, year, month, day, hour = '0'] = match;
  const wallClock = Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour));
  return new Intl.DateTimeFormat('es-CO', { ...options, timeZone: 'UTC' }).format(wallClock);
}

export const formatSalesAxisDate = (key: string, period: PeriodValue): string =>
  format(key, AXIS[period]);

export const formatSalesDetailDate = (key: string, period: PeriodValue): string =>
  format(key, DETAIL[period]);
