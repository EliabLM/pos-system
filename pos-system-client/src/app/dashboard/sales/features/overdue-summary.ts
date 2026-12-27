import type { SalePage } from '@pos/dto-types';

export type OverdueSummary = NonNullable<SalePage['overdue']>;

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

export function overdueCountsText(summary: OverdueSummary, storeName?: string): string {
  const sales = plural(summary.salesCount, 'venta', 'ventas');
  const none = summary.withoutCustomerCount;
  let text: string;
  if (summary.customersCount === 0) text = `${sales} sin cliente`;
  else {
    text = `${sales} de ${plural(summary.customersCount, 'cliente', 'clientes')}`;
    if (none > 0) text += ` y ${none} sin cliente`;
  }
  return storeName ? `${text} · ${storeName}` : text;
}

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

export function dueDayText(day: string): string {
  const [, month = '', date = ''] = day.split('-');
  return `${Number(date)} ${MONTHS[Number(month) - 1] ?? ''}`.trim();
}
