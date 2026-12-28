import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  excelWrittenOffToast,
  writtenOffCards,
  writtenOffDebtLabel,
  writtenOffEmpty,
  writtenOffFooter,
  receivableViewOf,
  writtenOffSaleText,
  writtenOffSubjectOf,
  type WrittenOffRowView,
} from './written-off-list';

const flat = (text: string) => text.replace(/\s/g, ' ');

const luis: WrittenOffRowView = {
  kind: 'SALE',
  id: 's1',
  number: 'V-0874',
  customer: { id: 'c1', name: 'Luis Herrera' },
  store: { id: 't1', name: 'Tienda Centro' },
  dueDate: '2026-11-10',
  markedAt: '2026-12-15T15:00:00.000Z',
  reason: 'Se fue de la ciudad y no contesta el teléfono.',
  markedBy: { id: 'u1', name: 'Eliab' },
  lost: 80_000,
  recovered: 0,
  stillLost: 80_000,
};

const ana: WrittenOffRowView = {
  ...luis,
  kind: 'OPENING_BALANCE',
  id: 'o1',
  number: null,
  customer: { id: 'c2', name: 'Ana Beltrán' },
  store: { id: 't2', name: 'Tienda Norte' },
  lost: 120_000,
  recovered: 20_000,
  stillLost: 100_000,
};

const summary = { count: 3, salesCount: 2, openingBalancesCount: 1, lost: 260_000, recovered: 20_000, stillLost: 240_000 };

test('las tres tarjetas: perdido, recuperado y lo que sigue perdido, con su explicación', () => {
  assert.deepEqual(writtenOffCards(summary, null).map((card) => ({ ...card, value: flat(card.value) })), [
    { testId: 'written-off-lost', label: 'Saldos perdidos', value: '$ 260.000', hint: '3 saldos · 2 ventas y 1 saldo inicial' },
    { testId: 'written-off-recovered', label: 'Recuperado', value: '$ 20.000', hint: 'Abonos recibidos después de la marca' },
    { testId: 'written-off-still', label: 'Siguen perdidos', value: '$ 240.000', hint: 'No cuentan en lo que te deben' },
  ]);
});

test('con tienda, la primera tarjeta dice cuál; con un solo saldo, en singular', () => {
  const one = { ...summary, count: 1, salesCount: 1, openingBalancesCount: 0, lost: 80_000, recovered: 0, stillLost: 80_000 };

  assert.equal(writtenOffCards(one, { id: 't1', name: 'Tienda Centro' })[0]?.hint, '1 saldo · Tienda Centro');
  assert.equal(writtenOffCards(one, null)[0]?.hint, '1 saldo');
  assert.equal(writtenOffCards({ ...one, count: 2, salesCount: 2 }, null)[0]?.hint, '2 saldos');
});

test('la fila dice la venta o «Saldo inicial» y la tienda', () => {
  assert.equal(writtenOffDebtLabel(luis), 'V-0874 · Tienda Centro');
  assert.equal(writtenOffDebtLabel(ana), 'Saldo inicial · Tienda Norte');
});

test('el pie cuenta los saldos y recuerda que no suman', () => {
  assert.deepEqual(writtenOffFooter(3, 3), {
    count: '3 saldos perdidos',
    note: 'Lo más reciente primero. No suman en el total por cobrar.',
  });
  assert.equal(writtenOffFooter(1, 1).count, '1 saldo perdido');
  assert.equal(writtenOffFooter(1, 3).count, '1 de 3 saldos perdidos');
});

test('sin saldos perdidos: el propietario aprende cómo se marca y el administrador ve su tienda', () => {
  assert.deepEqual(writtenOffEmpty({ owner: true, store: null, searching: null }), {
    title: 'No has dado ningún saldo por perdido',
    hint: 'Cuando un cliente no vaya a pagar, ábrelo en su venta o en su cuenta y elige «Dar por perdido».',
  });
  assert.deepEqual(writtenOffEmpty({ owner: false, store: { id: 't1', name: 'Tienda Centro' }, searching: null }), {
    title: 'No hay saldos perdidos en Tienda Centro',
    hint: 'Solo el propietario puede dar un saldo por perdido.',
  });
  assert.deepEqual(writtenOffEmpty({ owner: true, store: { id: 't2', name: 'Tienda Norte' }, searching: null }), {
    title: 'No hay saldos perdidos en Tienda Norte',
    hint: 'Prueba con otra tienda o con todas. Para dar uno por perdido, ábrelo en su venta o en su cuenta y elige «Dar por perdido».',
  });
  assert.deepEqual(writtenOffEmpty({ owner: true, store: null, searching: 'rios' }), {
    title: 'Ningún saldo perdido coincide con «rios»',
    hint: 'Revisa el nombre, el documento o el teléfono.',
  });
});

test('la descarga dice el archivo y qué trae', () => {
  assert.equal(
    excelWrittenOffToast('saldos-perdidos-28-dic-2026.xlsx'),
    'Se descargó saldos-perdidos-28-dic-2026.xlsx: cliente, venta o saldo inicial, fecha, motivo, perdido y recuperado.',
  );
});

test('en Ventas la venta perdida dice cuánto y desde cuándo', () => {
  assert.equal(
    flat(writtenOffSaleText({ stillLost: 80_000, markedAt: '2026-12-15T15:00:00.000Z' })),
    '$ 80.000 perdidos desde el 15 dic',
  );
  assert.equal(
    flat(writtenOffSaleText({ stillLost: 30_000, markedAt: '2026-12-15T15:00:00.000Z' })),
    '$ 30.000 perdidos desde el 15 dic',
  );
  assert.equal(
    writtenOffSaleText({ stillLost: 0, markedAt: '2026-12-15T15:00:00.000Z' }),
    'Recuperado después de darlo por perdido el 15 dic',
  );
});

test('el día de la marca es el de Colombia, no el de UTC', () => {
  assert.equal(
    flat(writtenOffSaleText({ stillLost: 10_000, markedAt: '2026-12-16T02:30:00.000Z' })),
    '$ 10.000 perdidos desde el 15 dic',
  );
});

test('deshacer devuelve lo que sigue perdido, con el vencimiento de siempre', () => {
  assert.deepEqual(writtenOffSubjectOf(ana), {
    kind: 'OPENING_BALANCE',
    id: 'o1',
    saleNumber: null,
    customerName: 'Ana Beltrán',
    balance: 100_000,
    paid: 20_000,
  });
  assert.deepEqual(writtenOffSubjectOf({ ...luis, customer: null }), {
    kind: 'SALE',
    id: 's1',
    saleNumber: 'V-0874',
    customerName: 'Sin cliente',
    balance: 80_000,
    paid: 0,
  });
});

test('si nadie debe y falla la consulta de perdidos, no dice que nadie debe', () => {
  const none = { hasWrittenOff: false, lostPending: false, lostFailed: false };
  assert.equal(receivableViewOf({ base: 'empty', ...none, lostFailed: true }), 'lost-error');
  assert.equal(receivableViewOf({ base: 'empty', ...none }), 'empty');
  assert.equal(receivableViewOf({ base: 'empty', ...none, lostPending: true }), 'loading');
  assert.equal(receivableViewOf({ base: 'empty', ...none, hasWrittenOff: true }), 'ready');
  assert.equal(receivableViewOf({ base: 'ready', ...none, lostFailed: true }), 'ready');
  assert.equal(receivableViewOf({ base: 'error', ...none, lostFailed: true }), 'error');
});
