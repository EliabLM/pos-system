import type { SalePage } from '@pos/dto-types';

export type OverdueSummary = NonNullable<SalePage['overdue']>;

export type OverdueCardState = 'loading' | 'total' | 'empty' | 'error-list-ok' | 'hidden';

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

export function overdueCardState({
  isPending,
  isPlaceholderData,
  isError,
  isFetchNextPageError,
  hasData,
  overdue,
}: {
  isPending: boolean;
  isPlaceholderData: boolean;
  isError: boolean;
  isFetchNextPageError: boolean;
  hasData: boolean;
  overdue: OverdueSummary | null | undefined;
}): OverdueCardState {
  if (isPending && !isError) return 'loading';
  if (isPlaceholderData) return 'loading';
  if (isError && !isFetchNextPageError) return hasData ? 'error-list-ok' : 'hidden';
  if (!overdue) return hasData ? 'error-list-ok' : 'hidden';
  return overdue.salesCount === 0 ? 'empty' : 'total';
}
