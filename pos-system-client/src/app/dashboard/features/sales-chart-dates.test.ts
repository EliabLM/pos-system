import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { formatSalesAxisDate } from './sales-chart-dates';
import { SalesChartTooltip } from './sales-chart-tooltip';

Object.assign(globalThis, { React });

const plain = (text: string) => text.replace(/\s/g, ' ');

const cases = [
  { period: 'day', key: '2026-09-05 00:00', axis: '12 a. m.', detail: '5 de sept, 12:00 a. m.' },
  { period: 'day', key: '2026-09-05 14:00', axis: '2 p. m.', detail: '5 de sept, 2:00 p. m.' },
  { period: 'week', key: '2026-09-05', axis: '5 de sept', detail: 'sábado, 5 de septiembre' },
  { period: 'month', key: '2026-01-01', axis: '1 de ene', detail: 'jueves, 1 de enero' },
  { period: 'year', key: '2026-01-01', axis: 'ene de 2026', detail: 'enero de 2026' },
] as const;

for (const zone of ['America/Bogota', 'Pacific/Kiritimati']) {
  for (const { period, key, axis, detail } of cases) {
    test(`${period} ${key} se lee igual en un navegador en ${zone}`, () => {
      process.env.TZ = zone;
      assert.equal(plain(formatSalesAxisDate(key, period)), axis);
      const html = renderToStaticMarkup(
        React.createElement(SalesChartTooltip, {
          active: true,
          period,
          label: key,
          payload: [{ dataKey: 'sales', value: 1000 }],
        })
      );
      assert.ok(plain(html).includes(`>${detail}</p>`), plain(html));
    });
  }
}
