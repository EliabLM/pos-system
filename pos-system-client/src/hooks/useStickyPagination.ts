import { useEffect, useState } from 'react';

export const useStickyPagination = (filtersKey: string, rowCount: number) => {
  const [pagination, setPagination] = useState({ pageIndex: 0, pageSize: 10 });

  useEffect(() => {
    setPagination((current) => ({ ...current, pageIndex: 0 }));
  }, [filtersKey]);

  const lastPage = Math.max(Math.ceil(rowCount / pagination.pageSize) - 1, 0);
  useEffect(() => {
    if (rowCount > 0 && pagination.pageIndex > lastPage) {
      setPagination((current) => ({ ...current, pageIndex: lastPage }));
    }
  }, [rowCount, pagination.pageIndex, lastPage]);

  return [pagination, setPagination] as const;
};
