import { type Dispatch, type SetStateAction, useEffect, useState } from 'react';

type Pagination = { pageIndex: number; pageSize: number };

export const useLastPageClamp = (
  rowCount: number,
  { pageIndex, pageSize }: Pagination,
  setPagination: Dispatch<SetStateAction<Pagination>>
) => {
  const lastPage = Math.max(Math.ceil(rowCount / pageSize) - 1, 0);
  useEffect(() => {
    if (rowCount > 0 && pageIndex > lastPage) {
      setPagination((current) => ({ ...current, pageIndex: lastPage }));
    }
  }, [rowCount, pageIndex, lastPage, setPagination]);
};

export const useStickyPagination = (filtersKey: string, rowCount = 0) => {
  const [pagination, setPagination] = useState({ pageIndex: 0, pageSize: 10 });

  useEffect(() => {
    setPagination((current) => ({ ...current, pageIndex: 0 }));
  }, [filtersKey]);

  useLastPageClamp(rowCount, pagination, setPagination);

  return [pagination, setPagination] as const;
};
