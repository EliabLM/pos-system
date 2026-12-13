import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DashboardStockAlerts } from './dashboard-stock-alerts';

Object.assign(globalThis, { React });

test('una alerta de stock no anuncia una acción que no existe', () => {
  const client = new QueryClient();
  client.setQueryData(
    ['dashboard', 'stock-alerts', '', undefined],
    [
      {
        productId: 'shoe',
        productName: 'Tenis',
        sku: null,
        currentStock: 0,
        minStock: 5,
        severity: 'critical',
      },
    ]
  );
  const html = renderToStaticMarkup(
    React.createElement(
      QueryClientProvider,
      { client },
      React.createElement(DashboardStockAlerts)
    )
  );
  client.clear();

  assert.match(html, />Tenis</);
  assert.doesNotMatch(html, /Próximamente|Generar orden/);
});
