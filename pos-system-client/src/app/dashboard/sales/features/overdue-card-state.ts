import type { OverdueSummary } from './overdue-summary';

export type OverdueCardState = 'loading' | 'total' | 'empty' | 'error-list-ok' | 'error-with-list-failed';

export function overdueCardState({
  isLoading,
  isPlaceholderData,
  isError,
  isFetchNextPageError,
  hasData,
  overdue,
}: {
  isLoading: boolean;
  isPlaceholderData: boolean;
  isError: boolean;
  isFetchNextPageError: boolean;
  hasData: boolean;
  overdue: OverdueSummary | null | undefined;
}): OverdueCardState {
  if (isLoading || isPlaceholderData) return 'loading';
  if (isError && !isFetchNextPageError) return hasData ? 'error-list-ok' : 'error-with-list-failed';
  if (!overdue) return 'error-list-ok';
  return overdue.salesCount === 0 ? 'empty' : 'total';
}
