import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SalesChartTooltip } from './sales-chart-tooltip';

Object.assign(globalThis, { React });

const render = (): string =>
  renderToStaticMarkup(
    React.createElement(SalesChartTooltip, {
      active: true,
      period: 'week',
      label: '2026-11-21',
      payload: [{ value: 7000 }],
    }),
  );

test('names the current period series', () => {
  assert.match(render(), /Periodo actual/);
});
