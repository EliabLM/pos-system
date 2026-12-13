import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DataTable as Brands } from '../brands/features/data-table';
import { DataTable as Categories } from '../categories/features/data-table';
import { DataTable as Customers } from '../customers/features/data-table';
import { MovementsDataTable as Movements } from '../movements/features/movements-data-table';
import { DataTable as PaymentMethods } from '../payment-methods/features/data-table';
import { DataTable as Products } from '../products/features/data-table';
import Purchases from '../purchases/features/data-table';
import { DataTable as Sales } from '../sales/features/data-table';
import { DataTable as Stores } from '../stores/features/data-table';
import { DataTable as Suppliers } from '../suppliers/features/data-table';
import { DataTable as UnitMeasures } from '../unit-measures/features/data-table';
import { DataTable as Users } from '../users/features/data-table';

Object.assign(globalThis, { React });

const noop = () => {};

const render = (table: unknown, props: Record<string, unknown> = {}) => {
  const client = new QueryClient();
  const html = renderToStaticMarkup(
    React.createElement(
      QueryClientProvider,
      { client },
      React.createElement(table as React.FC<Record<string, unknown>>, {
        data: [],
        columns: [],
        loading: false,
        refreshing: false,
        showFilters: false,
        setSheetOpen: noop,
        setItemSelected: noop,
        setDetailSheetOpen: noop,
        setDetailCustomer: noop,
        setDetailSupplier: noop,
        ...props,
      })
    )
  );
  client.clear();
  return html.replaceAll('<!-- -->', '');
};

for (const [name, table] of Object.entries({
  Brands,
  Categories,
  Customers,
  Movements,
  PaymentMethods,
  Products,
  Sales,
  Stores,
  Suppliers,
  UnitMeasures,
  Users,
})) {
  test(`${name}: una tabla vacía tiene una página`, () => {
    assert.match(render(table), />Página 1 de 1</);
  });
}

for (const [name, table] of Object.entries({
  Customers,
  Movements,
  Products,
  Sales,
})) {
  test(`${name}: filtrar sin coincidencias lo dice`, () => {
    const html = render(table, { filtered: true });
    assert.match(html, />Sin resultados para la búsqueda</);
    assert.doesNotMatch(html, /registrados|Crear Primer/);
  });
}

test('Products: sin filtros invita a crear el primer producto', () => {
  assert.match(render(Products), />No hay productos registrados</);
});

for (const [name, table] of Object.entries({
  Brands,
  Categories,
  Customers,
  Movements,
  PaymentMethods,
  Products,
  Purchases,
  Sales,
  Stores,
  Suppliers,
  UnitMeasures,
  Users,
})) {
  test(`${name}: el mensaje de tabla vacía se ajusta a lo visible`, () => {
    assert.match(render(table), /data-slot="table-message"/);
  });
}

const all = {
  Brands,
  Categories,
  Customers,
  Movements,
  PaymentMethods,
  Products,
  Purchases,
  Sales,
  Stores,
  Suppliers,
  UnitMeasures,
  Users,
};

for (const [name, table] of Object.entries(all)) {
  test(`${name}: la primera carga muestra encabezados y esqueleto`, () => {
    const html = render(table, { loading: true, refreshing: true });
    assert.match(html, /<th[\s>]/);
    assert.match(html, /data-slot="skeleton"/);
    assert.match(html, /class="sr-only"[^>]*>Cargando\.\.\.</);
    assert.doesNotMatch(html, /data-slot="table-message"|table-refreshing/);
  });

  test(`${name}: al recargar no vuelve el esqueleto`, () => {
    const html = render(table, { refreshing: true });
    assert.match(html, /data-slot="table-refreshing"/);
    assert.doesNotMatch(html, /data-slot="skeleton"|Cargando|Actualizando/);
  });
}

test('Brands: al recargar, las filas se quedan', () => {
  const now = new Date('2026-01-05T12:00:00Z');
  const html = render(Brands, {
    refreshing: true,
    data: [{ id: '1', name: 'Marca X', isActive: true, createdAt: now, updatedAt: now }],
  });
  assert.match(html, />Marca X</);
  assert.match(html, /data-slot="table-refreshing"/);
});
