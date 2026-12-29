import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { LostBalancesKpi, LostBalancesLine, lostBalancesView } from './lost-balances';

Object.assign(globalThis, { React });

const spaced = <T extends object>(view: T): T =>
  Object.fromEntries(Object.entries(view).map(([key, value]) => [key, typeof value === 'string' ? value.replace(/\u00a0/g, ' ') : value])) as T;

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').replace(/\u00a0/g, ' ');

test('december: the line subtracts what was given up and says so in red', () => {
  const view = spaced(lostBalancesView({ writtenOff: 80_000, recovered: 0, lostBalances: -80_000 }));
  assert.deepEqual(view, {
    label: '(-) Saldos perdidos',
    amount: '− $ 80.000',
    writtenOff: '− $ 80.000',
    recovered: '$ 0',
    tone: 'loss',
    detailed: true,
    note: 'Lo dado por perdido en el período, menos lo recuperado.',
  });
});

test('february: what came back adds, in green and with a plus sign', () => {
  const view = spaced(lostBalancesView({ writtenOff: 0, recovered: 50_000, lostBalances: 50_000 }));
  assert.equal(view.label, '(+) Saldos perdidos');
  assert.equal(view.amount, '+ $ 50.000');
  assert.equal(view.recovered, '+ $ 50.000');
  assert.equal(view.writtenOff, '$ 0');
  assert.equal(view.tone, 'gain');
});

test('october: the line shows in zero with no breakdown', () => {
  const view = spaced(lostBalancesView({ writtenOff: 0, recovered: 0, lostBalances: 0 }));
  assert.equal(view.amount, '$ 0');
  assert.equal(view.tone, 'neutral');
  assert.equal(view.detailed, false);
  assert.equal(view.note, 'Nada dado por perdido ni recuperado en el período.');
});

test('undone the same day: zero, but the breakdown shows both sides', () => {
  const view = spaced(lostBalancesView({ writtenOff: 80_000, recovered: 80_000, lostBalances: 0 }));
  assert.equal(view.amount, '$ 0');
  assert.equal(view.detailed, true);
  assert.equal(view.recovered, '+ $ 80.000');
});

test('the line links to the Perdidos filter and lists both rows', () => {
  const html = renderToStaticMarkup(
    React.createElement(LostBalancesLine, { summary: { writtenOff: 80_000, recovered: 0, lostBalances: -80_000 } }),
  );
  assert.ok(html.includes('href="/dashboard/accounts-receivable?filtro=perdidos"'));
  const plain = text(html);
  for (const part of ['(-) Saldos perdidos', 'Ver saldos perdidos', 'Dados por perdidos', 'Recuperados', '− $ 80.000']) {
    assert.ok(plain.includes(part), part);
  }
});

test('the card is tinted only when the line subtracts', () => {
  const loss = renderToStaticMarkup(React.createElement(LostBalancesKpi, { summary: { writtenOff: 80_000, recovered: 0, lostBalances: -80_000 } }));
  const gain = renderToStaticMarkup(React.createElement(LostBalancesKpi, { summary: { writtenOff: 0, recovered: 50_000, lostBalances: 50_000 } }));
  assert.match(loss, /data-tone="loss"/);
  assert.match(gain, /data-tone="gain"/);
  assert.ok(text(loss).includes('Dados por perdidos menos recuperados'));
});

test('with a store chosen the link carries it', () => {
  const html = renderToStaticMarkup(
    React.createElement(LostBalancesLine, {
      summary: { writtenOff: 80_000, recovered: 0, lostBalances: -80_000 },
      storeId: 'store-centro',
    }),
  );
  assert.ok(html.includes('href="/dashboard/accounts-receivable?filtro=perdidos&amp;tienda=store-centro"'));
});
