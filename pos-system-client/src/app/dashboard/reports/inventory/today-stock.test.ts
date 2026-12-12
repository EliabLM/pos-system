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
