import assert from 'node:assert/strict';
import { test } from 'node:test';
import { overdueCardState } from './overdue-card-state';

const summary = { total: 5_000, salesCount: 1, customersCount: 1, withoutCustomerCount: 0 };
const base = {
  isLoading: false,
  isPlaceholderData: false,
  isError: false,
  isFetchNextPageError: false,
  hasData: true,
  overdue: summary as typeof summary | null | undefined,
};

test('al pasar a Vencida con los datos del filtro anterior (sin total) la tarjeta carga, no falla', () => {
  assert.equal(overdueCardState({ ...base, isPlaceholderData: true, overdue: null }), 'loading');
});

test('al cambiar un filtro con Vencida puesta no deja el total anterior como si fuera el actual', () => {
  assert.equal(overdueCardState({ ...base, isPlaceholderData: true }), 'loading');
});

test('la primera carga es cargando', () => {
  assert.equal(overdueCardState({ ...base, isLoading: true, hasData: false, overdue: undefined }), 'loading');
});

test('con el total a la vista muestra el total, o el vacío si no hay ventas', () => {
  assert.equal(overdueCardState(base), 'total');
  assert.equal(overdueCardState({ ...base, overdue: { ...summary, salesCount: 0, total: 0 } }), 'empty');
});

test('si falla Cargar más, el total de la primera página sigue valiendo', () => {
  assert.equal(overdueCardState({ ...base, isError: true, isFetchNextPageError: true }), 'total');
});

test('si falló la primera carga, el error dice que tampoco hay lista', () => {
  assert.equal(overdueCardState({ ...base, isError: true, hasData: false, overdue: undefined }), 'error-with-list-failed');
});

test('si la lista llegó sin total, el error dice que la lista sí está al día', () => {
  assert.equal(overdueCardState({ ...base, overdue: null }), 'error-list-ok');
});
