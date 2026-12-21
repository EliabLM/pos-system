import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MovementsDataTable } from './movements-data-table';

Object.assign(globalThis, { React });

const render = (total: number | undefined, pageIndex = 0) =>
  renderToStaticMarkup(
    React.createElement(MovementsDataTable, {
      data: [],
      total,
      pagination: { pageIndex, pageSize: 10 },
      onPaginationChange: () => {},
      loading: total === undefined,
      onRefresh: () => {},
      refreshing: false,
      showFilters: false,
    })
  );

const text = (html: string) => html.replace(/<!-- -->/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('las páginas y el total salen del total del servidor, no de las filas recibidas', () => {
  const shown = text(render(283, 1));
  assert.match(shown, /283 movimientos/);
  assert.match(shown, /Página 2 de 29/);
});

test('un solo movimiento va en singular y sin total todavía no dice cero', () => {
  assert.match(text(render(1)), /1 movimiento(?!s)/);
  assert.doesNotMatch(text(render(undefined)), /\d movimientos?/);
});
