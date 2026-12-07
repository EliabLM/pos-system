import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SalesChartTooltip } from './sales-chart-tooltip';

// tsx compiles these .tsx files with the classic JSX runtime (tsconfig "preserve").
Object.assign(globalThis, { React });

const render = (dataKey: string): string =>
  renderToStaticMarkup(
    React.createElement(SalesChartTooltip, {
      active: true,
      label: '2026-11-21',
      payload: [{ dataKey, value: 7000 }],
    }),
  );

test('names the current period series', () => {
  const html = render('sales');
  assert.match(html, /Periodo actual/);
  assert.doesNotMatch(html, /Periodo anterior/);
});

test('names the previous period series', () => {
  assert.match(render('previousSales'), /Periodo anterior/);
});
