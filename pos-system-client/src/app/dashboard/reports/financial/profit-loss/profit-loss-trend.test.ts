import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ProfitLossTrendLegend, TREND_SERIES, TrendTooltip, trendYDomain, type TrendPoint } from './profit-loss-trend';

Object.assign(globalThis, { React });

const lossPeriod: TrendPoint = {
  period: '2026-12-01',
  revenue: 100_000,
  cogs: 60_000,
  grossProfit: 40_000,
  operatingExpenses: 90_000,
  netProfit: -50_000,
};

const onlyExpenses: TrendPoint = {
  period: '2026-12-02',
  revenue: 0,
  cogs: 0,
  grossProfit: 0,
  operatingExpenses: 30_000,
  netProfit: -30_000,
};

function tooltip(point: TrendPoint): string {
  return renderToStaticMarkup(
    React.createElement(TrendTooltip, { active: true, payload: [{ payload: point }] }),
  );
}

test('the legend names the five series, expenses and net profit included', () => {
  const html = renderToStaticMarkup(React.createElement(ProfitLossTrendLegend));
  for (const name of ['Ingresos', 'Costo', 'Ganancia bruta', 'Gastos de operación', 'Ganancia neta']) {
    assert.match(html, new RegExp(`>${name}<`));
  }
  assert.equal(html.match(/<li/g)?.length, 5);
});

test('the legend colors are the ones of the series drawn', () => {
  const html = renderToStaticMarkup(React.createElement(ProfitLossTrendLegend));
  assert.equal(new Set(TREND_SERIES.map((series) => series.color)).size, 5);
  for (const series of TREND_SERIES) {
    assert.ok(html.includes(`background-color:${series.color}`), series.name);
  }
});

test('the y axis reaches below zero when a period loses money', () => {
  assert.deepEqual(trendYDomain([lossPeriod]), [-50_000, 'auto']);
});

test('the y axis still starts at zero when every value is positive', () => {
  const gain: TrendPoint = { ...lossPeriod, operatingExpenses: 10_000, netProfit: 30_000 };
  assert.deepEqual(trendYDomain([gain]), [0, 'auto']);
});

test('the tooltip of a losing period shows its expenses and its negative net profit', () => {
  const html = tooltip(lossPeriod);
  assert.match(html, /Gastos de operación/);
  assert.match(html, /Ganancia neta/);
  assert.match(html, /-\$\s?50\.000/);
  assert.match(html, /\$\s?90\.000/);
});

test('the tooltip of a period with only expenses shows them against zero revenue', () => {
  const html = tooltip(onlyExpenses);
  assert.match(html, /\$\s?30\.000/);
  assert.match(html, /-\$\s?30\.000/);
});

test('the tooltip stays hidden while no period is hovered', () => {
  assert.equal(renderToStaticMarkup(React.createElement(TrendTooltip, { active: false, payload: [] })), '');
});
