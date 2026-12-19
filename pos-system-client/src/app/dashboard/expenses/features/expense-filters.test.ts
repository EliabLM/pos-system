import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expenseSearch, hasActiveFilters, parseExpenseFilters } from './expense-filters';

const TODAY = '2026-03-13';
const ID = '3f2b8c1e-5a4d-4e6f-8a7b-1c2d3e4f5a6b';
const parse = (query: string) => parseExpenseFilters(new URLSearchParams(query), TODAY);

test('sin nada en la URL la lista abre en hoy y sin filtros', () => {
  const filters = parse('');
  assert.deepEqual(filters, { from: TODAY, to: TODAY, categoryId: undefined, storeId: undefined });
  assert.equal(hasActiveFilters(filters, TODAY), false);
  assert.equal(expenseSearch(filters, TODAY), '');
});

test('lee el rango, la categoría y la tienda de la URL', () => {
  const filters = parse(`from=2026-03-01&to=2026-03-10&category=${ID}&store=${ID}`);
  assert.deepEqual(filters, { from: '2026-03-01', to: '2026-03-10', categoryId: ID, storeId: ID });
  assert.equal(hasActiveFilters(filters, TODAY), true);
});

test('store=none es todo el negocio, sin tienda', () => {
  assert.equal(parse('store=none').storeId, 'none');
});

test('lo que no sirve se ignora y vuelve a hoy', () => {
  assert.deepEqual(parse('from=ayer&to=2026-03-10'), parse(''));
  assert.deepEqual(parse('from=2026-03-10&to=2026-03-01'), parse(''));
  assert.deepEqual(parse('from=2026-03-01&to=2026-03-14'), parse(''));
  assert.equal(parse('category=abc&store=xyz').categoryId, undefined);
  assert.equal(parse('category=abc&store=xyz').storeId, undefined);
});

test('escribe en la URL solo lo que se aparta del valor por defecto, y lo que escribe se lee igual', () => {
  const filters = { from: '2026-03-01', to: '2026-03-10', categoryId: ID, storeId: 'none' };
  const search = expenseSearch(filters, TODAY);
  assert.equal(search, `from=2026-03-01&to=2026-03-10&category=${ID}&store=none`);
  assert.deepEqual(parse(search), filters);
  assert.equal(expenseSearch({ from: TODAY, to: TODAY, categoryId: ID, storeId: undefined }, TODAY), `category=${ID}`);
});

test('solo cambiar el período a otro día cuenta como filtro', () => {
  assert.equal(hasActiveFilters({ from: '2026-03-12', to: '2026-03-12', categoryId: undefined, storeId: undefined }, TODAY), true);
});
