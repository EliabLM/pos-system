import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  customerDetail,
  errorTextOf,
  excelScopeNote,
  filterFromQuery,
  screenStateOf,
  storeLabel,
  customerName,
  customersText,
  dueText,
  footerText,
  overdueHint,
  totalHint,
  visibleRows,
} from './accounts-receivable';

const marta = {
  id: 'c1',
  firstName: 'Marta',
  lastName: 'Gómez',
  document: '1.047.392.115',
  documentType: 'CC',
  phone: '300 482 1937',
  isActive: true,
};

const row = (customer: typeof marta | null, overdue: number, oldestDueDate: string | null = '2026-12-12') => ({
  customer,
  balance: 250_000,
  overdue,
  salesCount: 3,
  openingBalancesCount: 0,
  oldestDueDate,
});

test('el nombre del cliente, o «Sin cliente» para las ventas viejas que no tienen uno', () => {
  assert.equal(customerName(row(marta, 0)), 'Marta Gómez');
  assert.equal(customerName(row(null, 0)), 'Sin cliente');
});

test('debajo del nombre van el documento y el teléfono, o lo que falte', () => {
  assert.equal(customerDetail(marta), 'CC 1.047.392.115 · 300 482 1937');
  assert.equal(customerDetail({ ...marta, phone: null }), 'CC 1.047.392.115 · Sin teléfono');
  assert.equal(customerDetail({ ...marta, document: null, documentType: null }), '300 482 1937');
  assert.equal(customerDetail({ ...marta, document: null, phone: null }), 'Sin teléfono');
  assert.equal(customerDetail(null), 'Ventas viejas sin cliente');
});

test('el vencimiento más viejo: rojo si ya pasó, «Vence» si no, y sin fecha', () => {
  assert.equal(dueText(row(marta, 80_000)), '12 dic');
  assert.equal(dueText(row(marta, 0, '2026-12-31')), 'Vence 31 dic');
  assert.equal(dueText(row(marta, 0, null)), 'Sin vencimiento');
});

test('los clientes se cuentan en singular y plural', () => {
  assert.equal(customersText(1), '1 cliente');
  assert.equal(customersText(6), '6 clientes');
});

test('la tarjeta del total dice cuántos clientes y, si hay una, la tienda', () => {
  assert.equal(totalHint({ customers: 6 }, null), '6 clientes');
  assert.equal(totalHint({ customers: 4 }, { id: 's1', name: 'Tienda Centro' }), '4 clientes · Tienda Centro');
  assert.equal(
    totalHint({ customers: 6, openingBalances: { count: 2 } }, null),
    '6 clientes · incluye saldos iniciales',
  );
});

test('la tarjeta de lo vencido cuenta «Sin cliente» solo cuando tiene algo vencido', () => {
  assert.equal(overdueHint({ overdue: 0, overdueCustomers: 0, withoutCustomer: null }), 'Nada vencido');
  assert.equal(
    overdueHint({ overdue: 1_280_000, overdueCustomers: 4, withoutCustomer: { balance: 260_000, overdue: 260_000 } }),
    '4 clientes, contando «Sin cliente»',
  );
  assert.equal(overdueHint({ overdue: 80_000, overdueCustomers: 1, withoutCustomer: { balance: 50_000, overdue: 0 } }), '1 cliente');
});

test('Vencidos deja solo las filas con algo vencido', () => {
  const rows = [row(marta, 80_000), row(null, 0), row({ ...marta, id: 'c2' }, 0)];
  assert.equal(visibleRows(rows, 'ALL').length, 3);
  assert.deepEqual(visibleRows(rows, 'OVERDUE'), [rows[0]]);
});

test('el pie dice cuántos se ven de cuántos, y la tienda si hay una', () => {
  assert.equal(footerText({ shown: 6, total: 6, store: null }), '6 clientes');
  assert.equal(footerText({ shown: 1, total: 6, store: null }), '1 de 6 clientes');
  assert.equal(footerText({ shown: 4, total: 4, store: { id: 's1', name: 'Tienda Centro' } }), '4 clientes en Tienda Centro');
  assert.equal(footerText({ shown: 0, total: 1, store: null }), '0 de 1 cliente');
});

test('mientras llegan las cifras de otra tienda, la pantalla carga en vez de mostrar las anteriores', () => {
  const base = { isLoading: false, isPlaceholderData: false, error: null, hasData: true, owesNothing: false, filtered: false };
  assert.equal(screenStateOf({ ...base, isLoading: true, hasData: false }), 'loading');
  assert.equal(screenStateOf({ ...base, isPlaceholderData: true }), 'loading');
  assert.equal(screenStateOf({ ...base, isPlaceholderData: true, owesNothing: true }), 'loading');
  assert.equal(screenStateOf(base), 'ready');
});

test('sin nada por cobrar es el vacío solo sin filtro de tienda', () => {
  const base = { isLoading: false, isPlaceholderData: false, error: null, hasData: true, owesNothing: true, filtered: false };
  assert.equal(screenStateOf(base), 'empty');
  assert.equal(screenStateOf({ ...base, filtered: true }), 'ready');
});

test('un error es error aunque haya cifras viejas', () => {
  const base = { isLoading: false, isPlaceholderData: false, hasData: true, owesNothing: false, filtered: true };
  assert.equal(screenStateOf({ ...base, error: { status: 404 } }), 'error');
  assert.equal(screenStateOf({ ...base, hasData: false, error: new Error('red') }), 'error');
});

test('el error dice qué pasó: la tienda, la tienda asignada o la conexión', () => {
  assert.deepEqual(errorTextOf({ status: 404 }), {
    title: 'No encontramos esa tienda',
    hint: 'Puede que la hayan borrado. Escoge otra tienda o todas.',
  });
  assert.deepEqual(errorTextOf({ status: 403 }), {
    title: 'No tienes una tienda asignada',
    hint: 'Pídele al propietario que te asigne una para ver lo que te deben.',
  });
  assert.deepEqual(errorTextOf(new Error('Failed to fetch')), {
    title: 'No se pudo cargar lo que te deben',
    hint: 'Revisa tu conexión e inténtalo de nuevo.',
  });
});

test('el selector nombra las tiendas inactivas', () => {
  assert.equal(storeLabel({ name: 'Norte', isActive: true }), 'Norte');
  assert.equal(storeLabel({ name: 'Sur', isActive: false }), 'Sur (inactiva)');
});

test('con Vencidos activo el Excel avisa que trae todas las deudas de la tienda elegida', () => {
  assert.equal(
    excelScopeNote({ filter: 'OVERDUE', storeName: 'Tienda Centro' }),
    'El Excel trae todas las deudas de Tienda Centro, no solo las vencidas.',
  );
  assert.equal(
    excelScopeNote({ filter: 'OVERDUE', storeName: null }),
    'El Excel trae todas las deudas de todas las tiendas, no solo las vencidas.',
  );
  assert.equal(
    excelScopeNote({ filter: 'OVERDUE', storeName: null, ownStore: true }),
    'El Excel trae todas las deudas de tu tienda, no solo las vencidas.',
  );
});

test('con Todos no hay nada que aclarar junto al Excel', () => {
  assert.equal(excelScopeNote({ filter: 'ALL', storeName: 'Tienda Centro' }), null);
  assert.equal(excelScopeNote({ filter: 'ALL', storeName: null }), null);
});

test('?filtro=perdidos opens the Perdidos filter; anything else, all', () => {
  assert.equal(filterFromQuery('perdidos'), 'LOST');
  assert.equal(filterFromQuery('vencidos'), 'OVERDUE');
  assert.equal(filterFromQuery(null), 'ALL');
  assert.equal(filterFromQuery('otra'), 'ALL');
});
