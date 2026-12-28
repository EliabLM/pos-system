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
  writeOffOutcome,
  recoveryNotice,
  recoveryOverMax,
  recoveryToast,
  recoveryShiftLine,
  lastRecoveredAt,
  lostWhenSent,
  recoveredWriteOffNotice,
} from './write-off';

const LUISA = { id: 'u', name: 'Luisa' };
const figures = (lost: number, recovered: number) => ({ lost, recovered, stillLost: lost - recovered });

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
      [null, 'Si después paga, recibes el abono como siempre. Puedes deshacerlo cuando quieras.'],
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
      'Si después paga, recibes el abono como siempre. Puedes deshacerlo cuando quieras.',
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
    writeOff: { reason: 'Se fue de la ciudad y no contesta el teléfono.', markedAt: '2026-12-15T15:00:00.000Z', markedBy: LUISA, ...figures(80_000, 0) },
  });

  assert.equal(banner.title, 'Saldo perdido desde el 15 dic 2026');
  assert.equal(plain(banner.amount), '$ 80.000');
  assert.equal(banner.recovery, null);
  assert.equal(banner.detail, 'Lo marcó Luisa: «Se fue de la ciudad y no contesta el teléfono.»');
});

test('con un abono, el aviso dice lo recuperado y lo que sigue perdido', () => {
  const banner = writeOffBanner({
    writeOff: { reason: 'x', markedAt: '2026-12-15T15:00:00.000Z', markedBy: LUISA, ...figures(80_000, 50_000) },
  });

  assert.equal(plain(banner.amount), '$ 80.000');
  assert.equal(plain(banner.recovery ?? ''), 'recuperado $ 50.000, siguen perdidos $ 30.000');
});

test('pagado del todo: cuándo estuvo perdido y cuánto se recuperó', () => {
  const writeOff = { reason: 'x', markedAt: '2026-12-15T15:00:00.000Z', markedBy: LUISA, ...figures(80_000, 80_000) };

  assert.equal(
    plain(recoveredWriteOffNotice({ kind: 'SALE', writeOff, lastRecoveredAt: '2027-02-03T21:00:00.000Z' })),
    'Estuvo perdida del 15 dic 2026 al 3 feb 2027. Se recuperaron $ 80.000.',
  );
  assert.equal(
    plain(recoveredWriteOffNotice({ kind: 'OPENING_BALANCE', writeOff, lastRecoveredAt: '2027-02-03T21:00:00.000Z' })),
    'Estuvo perdido del 15 dic 2026 al 3 feb 2027. Se recuperaron $ 80.000.',
  );
});

test('recibir un abono de un saldo perdido explica que cuenta como recuperado', () => {
  const writeOff = { reason: 'x', markedAt: '2026-12-15T15:00:00.000Z', markedBy: LUISA, ...figures(80_000, 0) };
  const notice = recoveryNotice(writeOff);

  assert.equal(plain(notice.lead), 'Faltan $ 80.000, perdidos desde el 15 dic. Lo que pague cuenta como');
  assert.equal(notice.strong, 'recuperado');
  assert.equal(notice.tail, '; el resto sigue perdido.');
  assert.equal(plain(recoveryOverMax(80_000)), 'Faltan $ 80.000. Escribe $ 80.000 o menos.');
});

test('el aviso al recibirlo dice lo recuperado y lo que sigue perdido, o que quedó pagado', () => {
  assert.equal(plain(recoveryToast({ kind: 'SALE', amount: 50_000, stillLost: 80_000 })), 'Abono recibido: $ 50.000 recuperados. Siguen perdidos $ 30.000.');
  assert.equal(plain(recoveryToast({ kind: 'SALE', amount: 80_000, stillLost: 80_000 })), 'Abono recibido: $ 80.000 recuperados. La venta quedó pagada.');
  assert.equal(
    plain(recoveryToast({ kind: 'OPENING_BALANCE', amount: 400_000, stillLost: 400_000 })),
    'Abono recibido: $ 400.000 recuperados. El saldo inicial quedó pagado.',
  );
});

test('el día del aviso es el de Colombia', () => {
  const banner = writeOffBanner({
    writeOff: { reason: 'x', markedAt: '2026-12-16T03:00:00.000Z', markedBy: LUISA, ...figures(1, 0) },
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
    canWriteOffSale({ ...sale, writeOff: { reason: 'x', markedAt: '2026-12-15T15:00:00.000Z', markedBy: LUISA, ...figures(1, 0) } }, 'OWNER'),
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
});

test('el abono entra hoy en el turno abierto de quien cobra', () => {
  assert.equal(
    recoveryShiftLine({ cashRegister: { name: 'Caja 1', store: { name: 'Tienda Centro' } } }),
    'Entra hoy en tu turno: Caja 1 · Tienda Centro.',
  );
  assert.equal(recoveryShiftLine(null), null);
});

test('el último abono recuperado marca hasta cuándo estuvo perdido', () => {
  assert.equal(
    lastRecoveredAt([
      { paymentDate: '2026-10-20T15:00:00.000Z', recovered: false },
      { paymentDate: '2027-02-03T21:00:00.000Z', recovered: true },
      { paymentDate: '2027-01-10T21:00:00.000Z', recovered: true },
    ]),
    '2027-02-03T21:00:00.000Z',
  );
  assert.equal(lastRecoveredAt([{ paymentDate: '2026-10-20T15:00:00.000Z', recovered: false }]), null);
});

test('reintentar un abono usa lo que faltaba al mandarlo, no lo releído después', () => {
  assert.equal(lostWhenSent(null, 80_000), 80_000);
  assert.equal(lostWhenSent(80_000, 30_000), 80_000);
  assert.equal(plain(recoveryToast({ kind: 'SALE', amount: 50_000, stillLost: lostWhenSent(80_000, 30_000) })), 'Abono recibido: $ 50.000 recuperados. Siguen perdidos $ 30.000.');
});

test('pagada con abonos de antes de la marca, sin nada recuperado, no dice que se recuperaron $ 0', () => {
  const writeOff = { reason: 'x', markedAt: '2026-12-15T15:00:00.000Z', markedBy: LUISA, ...figures(0, 0) };

  assert.equal(
    plain(recoveredWriteOffNotice({ kind: 'SALE', writeOff, lastRecoveredAt: null })),
    'Se dio por perdida el 15 dic 2026, pero los abonos de antes de la marca ya la cubren: no quedó nada perdido.',
  );
  assert.equal(
    plain(recoveredWriteOffNotice({ kind: 'OPENING_BALANCE', writeOff, lastRecoveredAt: null })),
    'Se dio por perdido el 15 dic 2026, pero los abonos de antes de la marca ya lo cubren: no quedó nada perdido.',
  );
});
