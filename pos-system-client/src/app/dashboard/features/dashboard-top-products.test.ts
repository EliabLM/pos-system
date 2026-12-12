import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DashboardTopProducts } from './dashboard-top-products';

Object.assign(globalThis, { React });

const renderCard = () => {
  const client = new QueryClient();
  client.setQueryData(
    ['dashboard', 'top-products', '', 'today', undefined, 10],
    [
      {
        productId: 'shoe',
        productName: 'Tenis',
        productImage: null,
        quantitySold: 3,
        totalRevenue: 90000,
        numberOfSales: 2,
        percentageOfTotal: 100,
      },
    ]
  );
  const html = renderToStaticMarkup(
    React.createElement(
      QueryClientProvider,
      { client },
      React.createElement(DashboardTopProducts)
    )
  );
  client.clear();
  return html.replaceAll('<!-- -->', '');
};

test('la tabla no muestra una tendencia que no compara con otro periodo', () => {
  const html = renderCard();
  assert.match(html, />Tenis</);
  assert.doesNotMatch(html, /Tendencia/);
});
