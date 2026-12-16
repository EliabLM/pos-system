import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DashboardStockAlerts } from './dashboard-stock-alerts';

Object.assign(globalThis, { React });

function renderAlert(sku: string | null) {
  const client = new QueryClient();
  client.setQueryData(
    ['dashboard', 'stock-alerts', '', undefined],
    [
      {
        productId: 'shoe',
        productName: 'Tenis',
        sku,
        currentStock: 0,
        minStock: 2,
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
  return html.replace(/<!-- -->/g, '');
}

test('una alerta de stock no anuncia una acción que no existe', () => {
  const html = renderAlert(null);

  assert.match(html, />Tenis</);
  assert.doesNotMatch(html, /Próximamente|Generar orden/);
});

test('el stock actual muestra la existencia y el mínimo, sin el SKU', () => {
  const html = renderAlert('SKU004');

  assert.match(html, /Stock actual:<\/span> 0 \/ 2<\/div>/);
  assert.match(html, /SKU:<\/span> SKU004<\/div>/);
});

test('una alerta de un producto sin SKU no muestra la línea del SKU', () => {
  const html = renderAlert(null);

  assert.match(html, /Stock actual:<\/span> 0 \/ 2<\/div>/);
  assert.doesNotMatch(html, /SKU/);
});
