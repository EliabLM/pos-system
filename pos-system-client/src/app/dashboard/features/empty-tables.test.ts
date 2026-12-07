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

// tsx compiles these .tsx files with the classic JSX runtime (tsconfig "preserve").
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
  // The queries' cache timers would keep the test process alive.
  client.clear();
  return html.replaceAll('<!-- -->', '');
};

/** #216: an empty table said "Página 1 de 0". */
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

/** #216: a search without matches said there was nothing registered. */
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

/** #223: on a phone the message was centered on the whole table and cut off. */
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
