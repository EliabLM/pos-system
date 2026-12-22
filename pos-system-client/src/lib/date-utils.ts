import { BUSINESS_TIME_ZONE } from '@/lib/time';

export function parseLocalDateTime(dateTimeLocalString: string): Date {
  if (!dateTimeLocalString) {
    throw new Error('dateTimeLocalString es requerido');
  }

  const [datePart, timePart] = dateTimeLocalString.split('T');
  const [year, month, day] = datePart.split('-').map(Number);
  const [hours, minutes] = (timePart || '00:00').split(':').map(Number);

  const date = new Date(year, month - 1, day, hours, minutes, 0, 0);

  return date;
}

export function parseLocalDateStart(dateString: string): Date {
  if (!dateString) {
    throw new Error('dateString es requerido');
  }

  const [year, month, day] = dateString.split('-').map(Number);
  return new Date(year, month - 1, day, 0, 0, 0, 0);
}

export function parseLocalDateEnd(dateString: string): Date {
  if (!dateString) {
    throw new Error('dateString es requerido');
  }

  const [year, month, day] = dateString.split('-').map(Number);
  return new Date(year, month - 1, day, 23, 59, 59, 999);
}

export function formatDateTimeLocal(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');

  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

export function formatDateLocal(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
}

export function formatDate(date: Date): string {
  return date.toLocaleDateString('es-ES', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
}

const BUSINESS_DAY_ONLY = /^\d{4}-\d{2}-\d{2}$/;

const DAY = { day: '2-digit', month: '2-digit', year: 'numeric' } as const;
const TIME = { hour: 'numeric', minute: '2-digit' } as const;

const BUSINESS_FORMATS = {
  numericDay: DAY,
  shortDay: { day: '2-digit', month: 'short', year: 'numeric' },
  longDay: { day: 'numeric', month: 'long', year: 'numeric' },
  time: TIME,
  numericDateTime: { ...DAY, ...TIME },
  shortDateTime: { dateStyle: 'short', timeStyle: 'short' },
  longDateTime: { day: 'numeric', month: 'long', year: 'numeric', ...TIME },
} as const satisfies Record<string, Intl.DateTimeFormatOptions>;

export type BusinessDateStyle = keyof typeof BUSINESS_FORMATS;

const DAY_STYLE: Record<BusinessDateStyle, BusinessDateStyle> = {
  numericDay: 'numericDay',
  shortDay: 'shortDay',
  longDay: 'longDay',
  time: 'numericDay',
  numericDateTime: 'numericDay',
  shortDateTime: 'numericDay',
  longDateTime: 'longDay',
};

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(style: BusinessDateStyle, timeZone: string): Intl.DateTimeFormat {
  const key = `${timeZone}|${style}`;
  const cached = formatters.get(key);
  if (cached) return cached;
  const created = new Intl.DateTimeFormat('es-CO', { ...BUSINESS_FORMATS[style], timeZone });
  formatters.set(key, created);
  return created;
}

export function formatBusinessDateTime(
  value: Date | string | null | undefined,
  style: BusinessDateStyle
): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'string' && BUSINESS_DAY_ONLY.test(value)) {
    return formatterFor(DAY_STYLE[style], 'UTC').format(new Date(`${value}T12:00:00Z`));
  }
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return formatterFor(style, BUSINESS_TIME_ZONE).format(date);
}
