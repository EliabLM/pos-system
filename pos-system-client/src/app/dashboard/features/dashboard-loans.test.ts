import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { LoansSummary } from '@pos/dto-types';
import { LoansCard } from './dashboard-loans';

Object.assign(globalThis, { React });

const efrainLine = {
  loanId: 'a',
  lender: 'Don Efraín Rojas',
  frequency: 'DAILY' as const,
  count: 8,
  amount: 160_000,
  installmentAmount: 20_000,
  firstDate: '2026-12-24',
  lastDate: '2026-12-31',
};

const summary = (extra: Partial<LoansSummary> = {}): LoansSummary => ({
  outstanding: 1_000_000,
  open: 1,
  paid: 0,
  withPlan: 1,
  overdue: {
    amount: 40_000,
    count: 2,
    lines: [{ ...efrainLine, count: 2, amount: 40_000, firstDate: '2026-12-22', lastDate: '2026-12-23' }],
  },
  today: { amount: 20_000, count: 1 },
  upcoming: { from: '2026-12-24', to: '2026-12-31', amount: 160_000, count: 8, lines: [efrainLine] },
  ...extra,
});

const render = (data: LoansSummary) =>
  renderToStaticMarkup(React.createElement(LoansCard, data)).replace(/<!-- -->/g, '');

const text = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');

test('muestra lo vencido, la cuota de hoy y los próximos 7 días con una línea por préstamo', () => {
  const card = text(render(summary()));

  assert.match(card, /Préstamos/);
  assert.match(card, /Vencido \$ ?40\.000 2 cuotas de Don Efraín Rojas/);
  assert.match(card, /Cuota de hoy \$ ?20\.000 1 cuota/);
  assert.match(card, /Próximos 7 días \$ ?160\.000/);
  assert.match(card, /Don Efraín Rojas · 8 cuotas diarias de \$ ?20\.000, del 24 al 31 dic/);
});

test('dice que va aparte de proveedores y no cambia con el filtro de tienda, y abre Préstamos', () => {
  const html = render(summary());

  assert.match(text(html), /Aparte de proveedores\. No cambia con el filtro de tienda\./);
  assert.match(html, /href="\/dashboard\/loans"/);
  assert.match(text(html), /Ver préstamos/);
});

test('sin préstamos con plan la tarjeta no aparece', () => {
  assert.equal(render(summary({ withPlan: 0 })), '');
});

test('al día muestra Nada vencido, sin rojo, y los próximos 7 días', () => {
  const html = render(
    summary({
      overdue: { amount: 0, count: 0, lines: [] },
      today: { amount: 0, count: 0 },
    })
  );

  assert.match(text(html), /Vencido \$ ?0 Nada vencido/);
  assert.match(text(html), /Cuota de hoy \$ ?0 Ninguna cuota/);
  assert.doesNotMatch(html, /text-red-600/);
});

test('sin nada en 7 días dice Ninguna cuota por vencer', () => {
  const card = text(
    render(summary({ upcoming: { from: '2026-12-24', to: '2026-12-31', amount: 0, count: 0, lines: [] } }))
  );

  assert.match(card, /Próximos 7 días \$ ?0 Ninguna cuota/);
});

test('con más de tres préstamos por vencer lista tres y dice cuántos faltan', () => {
  const lines = ['A', 'B', 'C', 'D', 'E'].map((lender, index) => ({
    ...efrainLine,
    loanId: lender,
    lender,
    count: 1,
    amount: 10_000 * (5 - index),
    installmentAmount: 10_000 * (5 - index),
  }));
  const card = text(
    render(summary({ upcoming: { from: '2026-12-24', to: '2026-12-31', amount: 150_000, count: 5, lines } }))
  );

  assert.match(card, /A · 1 cuota diaria/);
  assert.match(card, /C · 1 cuota diaria/);
  assert.doesNotMatch(card, /D · 1 cuota/);
  assert.match(card, /y 2 préstamos más/);
});
