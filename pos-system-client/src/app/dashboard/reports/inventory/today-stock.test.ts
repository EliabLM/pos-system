import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Rotation from './rotation/page';
import StockStatus from './stock-status/page';
import Valuation from './valuation/page';

Object.assign(globalThis, { React });

const render = (page: React.FC) => {
  const client = new QueryClient();
  const html = renderToStaticMarkup(
    React.createElement(QueryClientProvider, { client }, React.createElement(page))
  );
  client.clear();
  return html;
};

for (const [name, page] of Object.entries({ StockStatus, Valuation })) {
  test(`${name}: no ofrece un período y dice que las cifras son del stock de hoy`, () => {
    const html = render(page);
    assert.doesNotMatch(html, />Período</);
    assert.match(html, /Las cifras son del stock de hoy/);
  });
}

test('Rotation: conserva el filtro de período', () => {
  assert.match(render(Rotation), />Período</);
});

test('Valuation: muestra el costo promedio por unidad de cada producto (#598)', () => {
  const client = new QueryClient();
  client.setQueryData(['reports', 'inventory', 'valuation', undefined], {
    summary: { totalInventoryValue: 24_000, totalProducts: 1, valueByCategory: { Despensa: 24_000 }, valueByBrand: {} },
    data: [
      {
        productId: 'p1',
        productName: 'Arroz',
        sku: 'ARZ-500',
        currentStock: 20,
        costPrice: 1_200,
        totalValue: 24_000,
        category: 'Despensa',
        brand: null,
        unitMeasure: null,
      },
    ],
  });
  const html = renderToStaticMarkup(
    React.createElement(QueryClientProvider, { client }, React.createElement(Valuation))
  );
  client.clear();

  assert.match(html.replace(/\s/g, ' '), /<span class="block">Costo promedio<\/span>\$ 1\.200\/unidad/);
});
