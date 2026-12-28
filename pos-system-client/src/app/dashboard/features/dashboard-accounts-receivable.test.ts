import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  AccountsReceivableCard,
  AccountsReceivableCardError,
  AccountsReceivableCardLoading,
  cardStateOf,
} from './dashboard-accounts-receivable';

Object.assign(globalThis, { React });

const summary = (total: number, overdue: number, overdueCustomers: number, customers = overdueCustomers) => ({
  total,
  overdue,
  customers,
  overdueCustomers,
  withoutCustomer: null,
});

const text = (html: string) => html.replace(/<!-- -->/g, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');

const render = (element: React.ReactElement) => renderToStaticMarkup(element);

test('muestra el total por cobrar y lo vencido con sus clientes, con las cifras de la pantalla', () => {
  const card = text(render(React.createElement(AccountsReceivableCard, summary(2_100_000, 1_280_000, 4, 9))));

  assert.match(card, /Cuentas por cobrar/);
  assert.match(card, /Lo que te deben tus clientes/);
  assert.match(card, /Total por cobrar Te deben tus clientes \$ ?2\.100\.000/);
  assert.match(card, /Vencido 4 clientes \$ ?1\.280\.000/);
});

test('con un cliente vencido habla en singular', () => {
  const card = text(render(React.createElement(AccountsReceivableCard, summary(300_000, 80_000, 1))));

  assert.match(card, /Vencido 1 cliente(?!s) \$ ?80\.000/);
});

test('sin nada por cobrar la tarjeta sigue y dice Nada vencido', () => {
  const card = text(render(React.createElement(AccountsReceivableCard, summary(0, 0, 0))));

  assert.match(card, /Total por cobrar Te deben tus clientes \$ ?0/);
  assert.match(card, /Vencido Nada vencido \$ ?0/);
});

test('aclara cuando lo vencido cuenta las ventas de Sin cliente', () => {
  const card = text(
    render(
      React.createElement(AccountsReceivableCard, {
        ...summary(500_000, 200_000, 2),
        withoutCustomer: { balance: 100_000, overdue: 50_000 },
      })
    )
  );

  assert.match(card, /2 clientes, contando «Sin cliente»/);
});

test('se distingue de Cuentas por pagar y abre Cuentas por cobrar', () => {
  const html = render(React.createElement(AccountsReceivableCard, summary(2_100_000, 1_280_000, 4)));

  assert.match(html, /href="\/dashboard\/accounts-receivable"/);
  assert.match(text(html), /Ver cuentas por cobrar/);
  assert.doesNotMatch(text(html), /proveedor|por pagar/);
  assert.match(html, /data-testid="dashboard-accounts-receivable"/);
});

test('cargando muestra el título y no cifras', () => {
  const html = render(React.createElement(AccountsReceivableCardLoading));

  assert.match(text(html), /Cuentas por cobrar Lo que te deben tus clientes/);
  assert.doesNotMatch(text(html), /\$/);
  assert.match(html, /data-testid="dashboard-accounts-receivable-loading"/);
});

test('si no carga dice qué pasó y ofrece Reintentar', () => {
  const html = render(React.createElement(AccountsReceivableCardError, { onRetry: () => undefined }));

  assert.match(text(html), /No se pudo cargar lo que te deben/);
  assert.match(text(html), /Reintentar/);
  assert.doesNotMatch(text(html), /\$/);
});

test('al cambiar de tienda no muestra las cifras de la anterior: mientras llegan las nuevas carga', () => {
  const base = { hasData: true, isError: false, isPlaceholderData: false };

  assert.equal(cardStateOf(base), 'ready');
  assert.equal(cardStateOf({ ...base, isPlaceholderData: true }), 'loading');
  assert.equal(cardStateOf({ ...base, hasData: false }), 'loading');
  assert.equal(cardStateOf({ ...base, isError: true, hasData: false }), 'error');
});
