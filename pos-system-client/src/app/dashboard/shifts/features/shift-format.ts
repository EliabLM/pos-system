export const money = (value: number | null | undefined) =>
  value === null || value === undefined
    ? '—'
    : `$ ${value.toLocaleString('es-CO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const dateTime = (value: unknown) => {
  if (!value) return '—';
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' });
};
