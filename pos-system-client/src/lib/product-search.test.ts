import { test } from 'node:test';
import assert from 'node:assert/strict';
import { productSearchFilters } from './product-search';
import { toProductQuery } from '@/lib/api/catalog';

test('el buscador de una venta pide solo los productos activos', () => {
  const filters = productSearchFilters('arroz', true);

  assert.deepEqual(filters, { search: 'arroz', isActive: true });
  assert.equal(toProductQuery(filters, undefined).status, 'active');
});

test('el buscador de movimientos sigue trayendo activos e inactivos', () => {
  const filters = productSearchFilters('arroz', false);

  assert.equal(toProductQuery(filters, undefined).status, 'all');
});

test('una búsqueda vacía no manda texto', () => {
  assert.deepEqual(productSearchFilters('', true), { search: undefined, isActive: true });
});

test('Venta Rápida usa el buscador de productos solo con los activos', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../components/quick-sale-dialog.tsx', import.meta.url), 'utf8');

  assert.match(source, /<ProductFilterCombobox[\s\S]*?\bactiveOnly\b/);
});
