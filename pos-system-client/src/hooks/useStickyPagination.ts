import { useEffect, useState } from 'react';

/**
 * Pagination of a table whose rows refresh on their own (spec #227): the person
 * stays on the page they are reading. Use it with `autoResetPageIndex: false`,
 * or react-table goes back to the first page on every refresh.
 *
 * It does go back to the first page when `filtersKey` changes, and to the last
 * one when rows disappear and the current page no longer exists.
 */
export const useStickyPagination = (filtersKey: string, rowCount: number) => {
  const [pagination, setPagination] = useState({ pageIndex: 0, pageSize: 10 });

  useEffect(() => {
    setPagination((current) => ({ ...current, pageIndex: 0 }));
  }, [filtersKey]);

  const lastPage = Math.max(Math.ceil(rowCount / pagination.pageSize) - 1, 0);
  useEffect(() => {
    // No rows also means «still loading»: keep the page until they arrive.
    if (rowCount > 0 && pagination.pageIndex > lastPage) {
      setPagination((current) => ({ ...current, pageIndex: lastPage }));
    }
  }, [rowCount, pagination.pageIndex, lastPage]);

  return [pagination, setPagination] as const;
};
