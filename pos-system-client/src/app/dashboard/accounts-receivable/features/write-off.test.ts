import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canWriteOffSale,
  isPastDueDay,
  undoWriteOffPrompt,
  writeOffBanner,
  writeOffPrompt,
  writeOffReasonError,
  writeOffToast,
  undoWriteOffToast,
  WRITTEN_OFF_ABONO_NOTICE,
  WRITTEN_OFF_RAISE_NOTICE,
  writeOffOutcome,
} from './write-off';

const plain = (text: string) => text.replace(/\s/g, ' ');

test('la confirmación de una venta dice cuánto se pierde, lo abonado y que el stock no vuelve', () => {
  const prompt = writeOffPrompt({ kind: 'SALE', saleNumber: 'V-0874', customerName: 'Luis Herrera', balance: 80_000, paid: 120_000 });

  assert.equal(prompt.title, 'Dar por perdido el saldo de V-0874');
  assert.equal(prompt.subtitle, 'Luis Herrera');
  assert.equal(plain(prompt.loss), '$ 80.000');
  assert.equal(plain(prompt.paid), '$ 120.000');
  assert.deepEqual(
    prompt.bullets.map((bullet) => [bullet.strong, bullet.text]),
    [
      ['El stock no vuelve.', 'Si te devolvió la mercancía, anula la venta.'],
      [null, 'Deja de sumar en Cuentas por cobrar y en lo vencido, y no sale en el Aviso de vencimientos.'],
      [null, 'Si después paga, deshaces la marca y recibes el abono. Puedes deshacerlo cuando quieras.'],
    ],
  );
  assert.equal(prompt.hint, 'Queda en la venta y en la Bitácora.');
  assert.equal(plain(prompt.confirm), 'Dar por perdido $ 80.000');
});

test('la de un saldo inicial avisa que no resta en Pérdidas y ganancias', () => {
  const prompt = writeOffPrompt({ kind: 'OPENING_BALANCE', saleNumber: null, customerName: 'Ferretería El Clavo', balance: 400_000, paid: 0 });

  assert.equal(prompt.title, 'Dar por perdido el saldo inicial');
  assert.equal(plain(prompt.paid), '$ 0');
  assert.deepEqual(
    prompt.bullets.map((bullet) => bullet.text),
    [
      'Si te devolvió la mercancía, anula la venta.',
      'Deja de sumar en Cuentas por cobrar y en lo vencido, y no sale en el Aviso de vencimientos.',
      'Es un saldo inicial: POS nunca lo contó como venta, así que no resta en Pérdidas y ganancias.',
      'Si después paga, deshaces la marca y recibes el abono. Puedes deshacerlo cuando quieras.',
    ],
  );
  assert.equal(prompt.hint, 'Queda en el saldo inicial y en la Bitácora.');
  assert.equal(plain(prompt.confirm), 'Dar por perdido $ 400.000');
});

test('el motivo es obligatorio', () => {
  assert.equal(writeOffReasonError('   '), 'Escribe el motivo: te ayuda a recordar qué pasó.');
  assert.equal(writeOffReasonError(''), 'Escribe el motivo: te ayuda a recordar qué pasó.');
  assert.equal(writeOffReasonError('x'.repeat(501)), 'El motivo admite hasta 500 caracteres.');
  assert.equal(writeOffReasonError(' Se fue de la ciudad '), null);
});

test('el aviso de saldo perdido dice desde cuándo, cuánto, quién y por qué', () => {
  const banner = writeOffBanner({
    writeOff: { reason: 'Se fue de la ciudad y no contesta el teléfono.', markedAt: '2026-12-15T15:00:00.000Z', markedBy: { id: 'u', name: 'Luisa' } },
    balance: 80_000,
  });

  assert.equal(banner.title, 'Saldo perdido desde el 15 dic 2026');
  assert.equal(plain(banner.amount), '$ 80.000');
  assert.equal(banner.detail, 'Lo marcó Luisa: «Se fue de la ciudad y no contesta el teléfono.»');
});

test('el día del aviso es el de Colombia', () => {
  const banner = writeOffBanner({
    writeOff: { reason: 'x', markedAt: '2026-12-16T03:00:00.000Z', markedBy: { id: 'u', name: 'Luisa' } },
    balance: 1,
  });

  assert.equal(banner.title, 'Saldo perdido desde el 15 dic 2026');
});

test('deshacer dice cuánto vuelve a deber y desde cuándo está vencido', () => {
  const sale = undoWriteOffPrompt({
    kind: 'SALE',
    saleNumber: 'V-0874',
    customerName: 'Luis Herrera',
    balance: 80_000,
    dueDate: '2026-11-10',
    overdue: true,
    markedAt: '2026-12-15T15:00:00.000Z',
  });

  assert.equal(plain(sale.lead), 'Luis Herrera vuelve a deber $ 80.000 de V-0874,');
  assert.equal(sale.due, 'vencidos desde el 10 nov');
  assert.equal(sale.tail, '. Vuelve a sumar en Cuentas por cobrar y en el Aviso de vencimientos.');
  assert.equal('note' in sale, false);

  const later = undoWriteOffPrompt({
    kind: 'OPENING_BALANCE',
    saleNumber: null,
    customerName: 'Ferretería El Clavo',
    balance: 400_000,
    dueDate: '2027-01-10',
    overdue: false,
    markedAt: '2026-12-15T15:00:00.000Z',
  });
  assert.equal(plain(later.lead), 'Ferretería El Clavo vuelve a deber $ 400.000 del saldo inicial,');
  assert.equal(later.due, 'que vencen el 10 ene');
});

test('solo el propietario da por perdida una venta a crédito con saldo que no está perdida', () => {
  const sale = { status: 'CREDIT' as const, balance: 80_000, writeOff: null };

  assert.equal(canWriteOffSale(sale, 'OWNER'), true);
  assert.equal(canWriteOffSale(sale, 'ADMIN'), false);
  assert.equal(canWriteOffSale({ ...sale, status: 'PAID' }, 'OWNER'), false);
  assert.equal(canWriteOffSale({ ...sale, status: 'CANCELLED' }, 'OWNER'), false);
  assert.equal(canWriteOffSale({ ...sale, balance: 0 }, 'OWNER'), false);
  assert.equal(
    canWriteOffSale({ ...sale, writeOff: { reason: 'x', markedAt: '2026-12-15T15:00:00.000Z', markedBy: { id: 'u', name: 'L' } } }, 'OWNER'),
    false,
  );
});

test('los avisos al terminar', () => {
  assert.equal(plain(writeOffToast({ kind: 'SALE', saleNumber: 'V-0874', customerName: 'Luis', balance: 80_000 })), 'Saldo de V-0874 dado por perdido: $ 80.000. El stock no cambió.');
  assert.equal(
    plain(writeOffToast({ kind: 'OPENING_BALANCE', saleNumber: null, customerName: 'Ferretería El Clavo', balance: 400_000 })),
    'Saldo inicial de Ferretería El Clavo dado por perdido: $ 400.000.',
  );
  assert.equal(plain(undoWriteOffToast({ kind: 'SALE', saleNumber: 'V-0874', customerName: 'Luis', balance: 80_000 })), 'V-0874 vuelve a deber $ 80.000.');
  assert.equal(WRITTEN_OFF_ABONO_NOTICE, 'Mientras siga perdido no recibe abonos. Para cobrarlo, el propietario deshace la marca.');
});

test('vencida es antes de hoy en Colombia', () => {
  const now = new Date('2026-12-16T03:00:00.000Z');
  assert.equal(isPastDueDay('2026-12-14', now), true);
  assert.equal(isPastDueDay('2026-12-15', now), false);
  assert.equal(isPastDueDay(null, now), false);
});

test('una marca sin respuesta queda congelada; un rechazo con motivo no', () => {
  assert.equal(writeOffOutcome(null), 'UNKNOWN');
  assert.equal(writeOffOutcome(502), 'UNKNOWN');
  assert.equal(writeOffOutcome(409), 'REJECTED');
  assert.equal(writeOffOutcome(422), 'REJECTED');
  assert.equal(WRITTEN_OFF_RAISE_NOTICE, 'Mientras siga perdido, el abono puede bajar pero no subir.');
});
