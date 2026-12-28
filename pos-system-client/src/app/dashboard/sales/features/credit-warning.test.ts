import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatPurchaseMoney } from '../../purchases/features/purchase-payments';
import { creditWarningOf, creditWarningState, creditWarningText, CREDIT_WARNING_ERROR } from './credit-warning';

const money = formatPurchaseMoney;
const centro = { id: 's1', name: 'Tienda Centro' };

test('con lo vencido y lo perdido dice los dos montos', () => {
  const text = creditWarningText({ overdue: 120_000, lost: 80_000, store: null }, false);
  assert.equal(text.title, `Debe ${money(120_000)} vencidos y tiene ${money(80_000)} perdidos.`);
  assert.equal(text.hint, 'Puedes seguir con la venta.');
});

test('si solo hay uno de los dos, dice solo ese', () => {
  assert.equal(creditWarningText({ overdue: 120_000, lost: 0, store: null }, false).title, `Debe ${money(120_000)} vencidos.`);
  assert.equal(creditWarningText({ overdue: 0, lost: 120_000, store: null }, false).title, `Tiene ${money(120_000)} perdidos.`);
});

test('al administrador le dice de qué tienda es lo que ve', () => {
  assert.equal(
    creditWarningText({ overdue: 80_000, lost: 0, store: centro }, false).title,
    `Debe ${money(80_000)} vencidos en Tienda Centro.`,
  );
  assert.equal(
    creditWarningText({ overdue: 80_000, lost: 25_000, store: centro }, false).title,
    `Debe ${money(80_000)} vencidos y tiene ${money(25_000)} perdidos en Tienda Centro.`,
  );
});

test('si la venta va a aprobación, el aviso dice que puede enviarla igual', () => {
  assert.equal(creditWarningText({ overdue: 1_000, lost: 0, store: null }, true).hint, 'Puedes enviarla a aprobación igual.');
});

test('sin vencido ni perdido no hay aviso', () => {
  assert.equal(creditWarningOf({ overdue: 0, lost: 0, store: null }), null);
  assert.equal(creditWarningOf(undefined), null);
  assert.deepEqual(creditWarningOf({ overdue: 0, lost: 5, store: null }), { overdue: 0, lost: 5, store: null });
});

const base = { credit: true, customerId: 'c1', isLoading: false, isError: false, data: { overdue: 10, lost: 0, store: null } };

test('solo se revisa en una venta a crédito con cliente', () => {
  assert.equal(creditWarningState({ ...base, credit: false }), 'none');
  assert.equal(creditWarningState({ ...base, customerId: null }), 'none');
});

test('mientras consulta no avisa ni estorba, y si falla lo dice sin bloquear', () => {
  assert.equal(creditWarningState({ ...base, isLoading: true, data: undefined }), 'checking');
  assert.equal(creditWarningState({ ...base, isError: true, data: undefined }), 'error');
  assert.match(CREDIT_WARNING_ERROR, /Puedes vender igual\.$/);
});

test('un cliente al día no tiene aviso y uno con deuda sí', () => {
  assert.equal(creditWarningState({ ...base, data: { overdue: 0, lost: 0, store: null } }), 'none');
  assert.equal(creditWarningState(base), 'warning');
});

test('no usa los datos de otro cliente mientras llegan los del escogido', () => {
  assert.equal(creditWarningState({ ...base, isPlaceholderData: true }), 'checking');
});
