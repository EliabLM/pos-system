import test from 'node:test';
import assert from 'node:assert/strict';
import { toCashRegistersQuery, toStoresQuery, toWebCashRegister } from './configuration';

test('los filtros de tiendas de la pantalla se traducen a los de la API', () => {
  assert.deepEqual(toStoresQuery(undefined, false, undefined), { status: 'all', limit: 100 });
  assert.deepEqual(toStoresQuery(true, false, 'c-2'), { status: 'active', cursor: 'c-2', limit: 100 });
  assert.deepEqual(toStoresQuery(false, false, undefined), { status: 'inactive', limit: 100 });
  assert.deepEqual(toStoresQuery(undefined, true, undefined), { status: 'all', includeDeleted: 'true', limit: 100 });
});

test('las cajas se piden todas, activas o no, y de una tienda si la pantalla la elige', () => {
  assert.deepEqual(toCashRegistersQuery(undefined, undefined), { status: 'all', limit: 100 });
  assert.deepEqual(toCashRegistersQuery('t-1', 'c-3'), { status: 'all', storeId: 't-1', cursor: 'c-3', limit: 100 });
});

test('una caja de la API llega a la pantalla con su tienda como objeto', () => {
  const register = toWebCashRegister({ id: 'c1', name: 'Caja 2', storeId: 't1', storeName: 'Centro', isActive: false });
  assert.deepEqual(register, { id: 'c1', name: 'Caja 2', isActive: false, storeId: 't1', store: { id: 't1', name: 'Centro' } });
});
