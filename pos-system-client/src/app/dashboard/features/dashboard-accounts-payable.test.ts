import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AccountsPayableCard } from './dashboard-accounts-payable';

Object.assign(globalThis, { React });

const summary = (
  overdue: number,
  overdueSuppliers: number,
  amount: number,
  count: number
) => ({
  total: overdue + amount,
  overdue,
  overdueSuppliers,
  suppliers: overdueSuppliers + 1,
  upcoming: { amount, count, from: '2026-12-24', to: '2026-12-31' },
});

const render = (data: ReturnType<typeof summary>) =>
  renderToStaticMarkup(
    React.createElement(AccountsPayableCard, data)
  ).replace(/<!-- -->/g, '');

const text = (html: string) =>
  html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');

test('muestra lo vencido con sus proveedores y lo de los próximos 7 días con sus cuotas', () => {
  const card = text(render(summary(880_000, 2, 1_100_000, 2)));

  assert.match(card, /Cuentas por pagar/);
  assert.match(card, /Vencido \$ ?880\.000 2 proveedores/);
  assert.match(card, /Próximos 7 días \$ ?1\.100\.000 2 cuotas/);
});

test('con un proveedor y una cuota habla en singular', () => {
  const card = text(render(summary(280_000, 1, 600_000, 1)));

  assert.match(card, /1 proveedor(?!es)/);
  assert.match(card, /1 cuota(?!s)/);
});

test('sin nada vencido solo muestra los próximos 7 días y dice Nada vencido', () => {
  const card = text(render(summary(0, 0, 1_100_000, 2)));

  assert.doesNotMatch(card, /Vencido \$/);
  assert.match(card, /Próximos 7 días \$ ?1\.100\.000 Nada vencido/);
});

test('con solo lo vencido y nada por vencer en 7 días muestra ambas cifras', () => {
  const card = text(render(summary(500_000, 1, 0, 0)));

  assert.match(card, /Vencido \$ ?500\.000 1 proveedor/);
  assert.match(card, /Próximos 7 días \$ ?0 Ninguna cuota/);
});

test('avisa que no cambia con el filtro de tienda y abre Cuentas por pagar', () => {
  const html = render(summary(880_000, 2, 1_100_000, 2));

  assert.match(text(html), /No cambia con el filtro de tienda/);
  assert.match(html, /href="\/dashboard\/accounts-payable"/);
  assert.match(text(html), /Ver cuentas por pagar/);
});

test('sin nada vencido ni por vencer en 7 días la tarjeta no aparece', () => {
  assert.equal(render(summary(0, 0, 0, 0)), '');
});
