import { formatBusinessDateTime } from '@/lib/date-utils';

export const money = (value: number | null | undefined) =>
  value === null || value === undefined
    ? '—'
    : `$ ${value.toLocaleString('es-CO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const dateTime = (value: unknown) =>
  formatBusinessDateTime(value instanceof Date ? value : value ? String(value) : null, 'shortDateTime');
