import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './table';

Object.assign(globalThis, { React });

const h = React.createElement;

const render = (loading: boolean, refreshing: boolean) =>
  renderToStaticMarkup(
    h(
      Table,
      { loading, refreshing },
      h(TableHeader, null, h(TableRow, null, h(TableHead, null, 'Nombre'), h(TableHead, null, 'Estado'))),
      h(TableBody, { columns: 2 }, h(TableRow, null, h(TableCell, null, 'Marca X'), h(TableCell, null, 'Activa')))
    )
  );

const count = (html: string, text: string) => html.split(text).length - 1;

test('primera carga: encabezados a la vista y filas de esqueleto', () => {
  const html = render(true, true);
  assert.match(html, />Nombre<\/th>/);
  assert.equal(count(html, 'data-slot="skeleton"'), 10);
  assert.match(html, /aria-busy="true"/);
  assert.doesNotMatch(html, /Marca X|table-refreshing/);
});

test('primera carga: «Cargando...» solo para el lector de pantalla', () => {
  const html = render(true, false);
  assert.equal(count(html, 'Cargando...'), 1);
  assert.match(html, /class="sr-only"[^>]*>Cargando\.\.\.</);
});

test('recarga con datos: se quedan y hay una señal discreta', () => {
  const html = render(false, true);
  assert.match(html, />Marca X</);
  assert.match(html, /data-slot="table-refreshing"/);
  assert.match(html, /aria-busy="true"/);
  assert.doesNotMatch(html, /skeleton|Cargando/);
});

test('en reposo no hay esqueleto ni señal', () => {
  const html = render(false, false);
  assert.match(html, /aria-busy="false"/);
  assert.doesNotMatch(html, /skeleton|table-refreshing|Cargando/);
});
