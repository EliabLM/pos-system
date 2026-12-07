import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { businessDayKey } from '@/lib/time';
import { DashboardCashStatus } from './dashboard-cash-status';

// tsx compiles these .tsx files with the classic JSX runtime (tsconfig "preserve").
Object.assign(globalThis, { React });

/** #216: server rendering sees no signed-in user, hence the empty organization in the key. */
const renderCard = (transactionCount: number) => {
  const client = new QueryClient();
  client.setQueryData(
    ['dashboard', 'cash-status', '', undefined, businessDayKey(new Date())],
    [
      {
        paymentMethodId: 'cash',
        paymentMethodName: 'Efectivo',
        paymentType: 'CASH',
        totalAmount: 1000,
        transactionCount,
        percentageOfTotal: 100,
      },
    ]
  );
  const html = renderToStaticMarkup(
    React.createElement(
      QueryClientProvider,
      { client },
      React.createElement(DashboardCashStatus)
    )
  );
  client.clear();
  // React separates adjacent text nodes with comments.
  return html.replaceAll('<!-- -->', '');
};

test('un solo pago se cuenta en singular', () => {
  assert.match(renderCard(1), />1 transacción</);
});

test('varios pagos se cuentan en plural', () => {
  assert.match(renderCard(2), />2 transacciones</);
});
