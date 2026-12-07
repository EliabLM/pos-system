import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useTable } from '@tanstack/react-table';

import { features, type AppColumnDef } from './table-features';

// react-table 9 only runs what is registered: a missing feature or function
// leaves a table unfiltered or unsorted without any error.

type Item = { id: string; code: string; date: Date; total: number };

const item = (n: number): Item => ({
  id: String(n),
  code: `OC-${n}`,
  date: new Date(Date.UTC(2026, 0, n)),
  total: n * 1000,
});

const data = [2, 10, 1, 11, 3, 4, 5, 6, 7, 8, 9, 12].map(item);

const columns: AppColumnDef<Item>[] = [
  { accessorKey: 'code' },
  { accessorKey: 'date' },
  { accessorKey: 'total' },
];

type State = {
  columnFilters?: { id: string; value: unknown }[];
  sorting?: { id: string; desc: boolean }[];
  pagination?: { pageIndex: number; pageSize: number };
  rowSelection?: Record<string, true>;
  columnVisibility?: Record<string, boolean>;
};

function render(state: State) {
  let result:
    | { codes: string[]; pages: number; selected: number; cells: number }
    | undefined;

  function Probe() {
    const table = useTable({
      features,
      data,
      columns,
      state: {
        columnFilters: [],
        sorting: [],
        pagination: { pageIndex: 0, pageSize: 10 },
        rowSelection: {},
        columnVisibility: {},
        ...state,
      },
      getRowId: (row) => row.id,
    });
    const { rows } = table.getRowModel();
    result = {
      codes: rows.map((row) => row.original.code),
      pages: table.getPageCount(),
      selected: table.getFilteredSelectedRowModel().rows.length,
      cells: rows[0]?.getVisibleCells().length ?? 0,
    };
    return null;
  }

  renderToStaticMarkup(createElement(Probe));
  assert.ok(result);
  return result;
}

test('paginates ten rows at a time', () => {
  assert.equal(render({}).codes.length, 10);
  assert.equal(render({}).pages, 2);
  assert.deepEqual(
    render({ pagination: { pageIndex: 1, pageSize: 10 } }).codes,
    ['OC-9', 'OC-12']
  );
});

test('filters text columns by a case-insensitive substring', () => {
  const { codes } = render({ columnFilters: [{ id: 'code', value: 'oc-1' }] });
  assert.deepEqual(codes, ['OC-10', 'OC-1', 'OC-11', 'OC-12']);
});

test('sorts dates, numbers and codes with embedded numbers', () => {
  const first = (id: string, desc: boolean) =>
    render({ sorting: [{ id, desc }] }).codes.slice(0, 3);

  assert.deepEqual(first('date', true), ['OC-12', 'OC-11', 'OC-10']);
  assert.deepEqual(first('total', false), ['OC-1', 'OC-2', 'OC-3']);
  assert.deepEqual(first('code', false), ['OC-1', 'OC-2', 'OC-3']);
});

test('counts selected rows and hides columns', () => {
  const result = render({
    rowSelection: { '1': true, '12': true },
    columnVisibility: { total: false },
  });
  assert.equal(result.selected, 2);
  assert.equal(result.cells, 2);
});
