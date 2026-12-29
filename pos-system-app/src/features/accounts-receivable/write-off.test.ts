import { describe, expect, it } from 'vitest';

import {
  isPastDueDay,
  lostWhenSent,
  recoveredWriteOffNotice,
  recoveryNotice,
  recoveryOverMax,
  recoveryToast,
  undoWriteOffPrompt,
  undoWriteOffToast,
  writeOffBanner,
  lastRecoveredAt,
  writeOffPrompt,
  writeOffReasonError,
  writeOffToast,
  writtenOffCards,
  writtenOffEmpty,
  writtenOffFooter,
  writtenOffRowNote,
  writtenOffRowTitle,
  writtenOffSaleText,
} from './write-off';

const luis = { reason: 'Se fue de la ciudad y no contesta el teléfono.', markedAt: '2026-12-15T15:00:00.000Z', markedBy: { id: 'u1', name: 'Luisa' }, lost: 80000, recovered: 0, stillLost: 80000 };
const sale = { kind: 'SALE' as const, saleNumber: 'V-0874', customerName: 'Luis Herrera', balance: 80000 };
const opening = { kind: 'OPENING_BALANCE' as const, saleNumber: null, customerName: 'Ana Beltrán', balance: 120000 };

describe('dar por perdido', () => {
  it('muestra lo que se pierde, lo que ya abonó y el botón con el monto', () => {
    const prompt = writeOffPrompt({ ...sale, paid: 120000 });
    expect(prompt.loss).toBe('$\u00a080.000');
    expect(prompt.paid).toBe('$\u00a0120.000');
    expect(prompt.confirm).toBe('Dar por perdido $\u00a080.000');
    expect(prompt.strong).toBe('El stock no vuelve.');
    expect(prompt.hint).toBe('Queda en la venta y en la Bitácora.');
    expect(prompt.notes).toEqual([]);
  });

  it('en un saldo inicial avisa que no resta en Pérdidas y ganancias', () => {
    const prompt = writeOffPrompt({ ...opening, paid: 0 });
    expect(prompt.hint).toBe('Queda en el saldo inicial y en la Bitácora.');
    expect(prompt.notes).toEqual(['Es un saldo inicial: POS nunca lo contó como venta, así que no resta en Pérdidas y ganancias.']);
  });

  it('pide el motivo y lo limita a 500 caracteres', () => {
    expect(writeOffReasonError('   ')).toBe('Escribe el motivo: te ayuda a recordar qué pasó.');
    expect(writeOffReasonError('x'.repeat(501))).toBe('El motivo admite hasta 500 caracteres.');
    expect(writeOffReasonError('x'.repeat(500))).toBeNull();
    expect(writeOffReasonError(' Se fue ')).toBeNull();
  });

  it('dice qué quedó con un aviso por tipo', () => {
    expect(writeOffToast(sale)).toBe('Saldo de V-0874 dado por perdido: $\u00a080.000. El stock no cambió.');
    expect(writeOffToast(opening)).toBe('Saldo inicial de Ana Beltrán dado por perdido: $\u00a0120.000.');
  });
});

describe('la marca en la venta', () => {
  it('arma el aviso con quién, cuándo y el motivo', () => {
    expect(writeOffBanner(luis)).toEqual({
      title: 'Saldo perdido desde el 15 dic',
      amount: '$\u00a080.000',
      recovery: null,
      detail: 'Lo marcó Luisa: «Se fue de la ciudad y no contesta el teléfono.»',
    });
  });

  it('con una parte recuperada dice cuánto sigue perdido', () => {
    expect(writeOffBanner({ ...luis, recovered: 30000, stillLost: 50000 }).recovery).toBe('recuperado $\u00a030.000, siguen perdidos $\u00a050.000');
  });

  it('en la lista de Ventas dice lo que sigue perdido o que se recuperó', () => {
    expect(writtenOffSaleText({ stillLost: 80000, markedAt: luis.markedAt })).toBe('$\u00a080.000 perdidos desde el 15 dic');
    expect(writtenOffSaleText({ stillLost: 0, markedAt: luis.markedAt })).toBe('Recuperado después de darlo por perdido el 15 dic');
  });

  it('un día de Colombia: las 11 p. m. del 15 sigue siendo el 15', () => {
    expect(writeOffBanner({ ...luis, markedAt: '2026-12-16T04:30:00.000Z' }).title).toBe('Saldo perdido desde el 15 dic');
  });

  it('avisa lo que pasó cuando ya se recuperó todo', () => {
    const paid = { ...luis, recovered: 80000, stillLost: 0 };
    expect(recoveredWriteOffNotice({ kind: 'SALE', writeOff: paid, lastRecoveredAt: '2027-02-10T15:00:00.000Z' })).toBe(
      'Estuvo perdida del 15 dic 2026 al 10 feb 2027. Se recuperaron $\u00a080.000.',
    );
    expect(recoveredWriteOffNotice({ kind: 'OPENING_BALANCE', writeOff: { ...luis, recovered: 0, stillLost: 0 }, lastRecoveredAt: null })).toBe(
      'Se dio por perdido el 15 dic 2026, pero los abonos de antes de la marca ya lo cubren: no quedó nada perdido.',
    );
  });
});

describe('lo recuperado', () => {
  it('toma el último abono que entró después de la marca', () => {
    const payments = [
      { paymentDate: '2026-10-20T15:00:00.000Z', recovered: false },
      { paymentDate: '2027-02-10T15:00:00.000Z', recovered: true },
      { paymentDate: '2027-01-05T15:00:00.000Z', recovered: true },
    ];
    expect(lastRecoveredAt(payments)).toBe('2027-02-10T15:00:00.000Z');
    expect(lastRecoveredAt([payments[0]!])).toBeNull();
  });
});

describe('deshacer', () => {
  it('dice cuánto vuelve a deber y desde cuándo vence', () => {
    expect(undoWriteOffPrompt({ ...sale, dueDate: '2026-11-10', overdue: true })).toEqual({
      lead: 'Luis Herrera vuelve a deber $\u00a080.000 de V-0874,',
      due: 'vencidos desde el 10 nov',
      tail: '. Vuelve a sumar en Cuentas por cobrar y en el Aviso de vencimientos.',
    });
    expect(undoWriteOffPrompt({ ...opening, dueDate: '2027-01-20', overdue: false }).due).toBe('que vencen el 20 ene');
    expect(undoWriteOffPrompt({ ...opening, dueDate: null, overdue: false }).due).toBeNull();
  });

  it('el aviso de haberlo deshecho', () => {
    expect(undoWriteOffToast(sale)).toBe('V-0874 vuelve a deber $\u00a080.000.');
    expect(undoWriteOffToast(opening)).toBe('Ana Beltrán vuelve a deber $\u00a0120.000 del saldo inicial.');
  });

  it('un vencimiento de ayer ya pasó, el de hoy no', () => {
    const now = new Date('2026-12-28T15:00:00.000Z');
    expect(isPastDueDay('2026-12-27', now)).toBe(true);
    expect(isPastDueDay('2026-12-28', now)).toBe(false);
    expect(isPastDueDay(null, now)).toBe(false);
  });
});

describe('abono de un saldo perdido', () => {
  it('explica que cuenta como recuperado y el resto sigue perdido', () => {
    expect(recoveryNotice(luis)).toEqual({
      lead: 'Faltan $\u00a080.000, perdidos desde el 15 dic. Lo que pague cuenta como',
      strong: 'recuperado',
      tail: '; el resto sigue perdido.',
    });
  });

  it('el tope es lo que sigue perdido', () => {
    expect(recoveryOverMax(80000)).toBe('Faltan $\u00a080.000. Escribe $\u00a080.000 o menos.');
  });

  it('dice lo que siguen perdidos o que quedó pagada', () => {
    expect(recoveryToast({ kind: 'SALE', amount: 50000, stillLost: 80000 })).toBe('Abono recibido: $\u00a050.000 recuperados. Siguen perdidos $\u00a030.000.');
    expect(recoveryToast({ kind: 'SALE', amount: 80000, stillLost: 80000 })).toBe('Abono recibido: $\u00a080.000 recuperados. La venta quedó pagada.');
    expect(recoveryToast({ kind: 'OPENING_BALANCE', amount: 120000, stillLost: 120000 })).toBe(
      'Abono recibido: $\u00a0120.000 recuperados. El saldo inicial quedó pagado.',
    );
  });

  it('un reintento usa lo que seguía perdido al mandarlo', () => {
    expect(lostWhenSent(null, 80000)).toBe(80000);
    expect(lostWhenSent(80000, 30000)).toBe(80000);
  });
});

describe('la lista Perdidos', () => {
  const summary = { count: 3, salesCount: 2, openingBalancesCount: 1, lost: 260000, recovered: 20000, stillLost: 240000 };

  it('arma las tres cifras tal cual las da la API', () => {
    expect(writtenOffCards(summary)).toEqual({
      still: { label: 'Siguen perdidos', value: '$\u00a0240.000', hint: 'No cuentan en lo que te deben' },
      lost: { label: 'Dados por perdidos', value: '$\u00a0260.000' },
      recovered: { label: 'Recuperado', value: '$\u00a020.000' },
    });
  });

  it('cada fila dice la deuda, la tienda, desde cuándo y lo recuperado', () => {
    const row = { kind: 'SALE' as const, number: 'V-0874', store: { id: 's1', name: 'Tienda Centro' }, markedAt: luis.markedAt, recovered: 0 };
    expect(writtenOffRowTitle(row)).toBe('V-0874 · Tienda Centro · desde el 15 dic');
    expect(writtenOffRowTitle({ ...row, kind: 'OPENING_BALANCE', number: null })).toBe('Saldo inicial · Tienda Centro · desde el 15 dic');
    expect(writtenOffRowNote(row)).toBe('Nada recuperado');
    expect(writtenOffRowNote({ ...row, recovered: 20000 })).toBe('Recuperado $\u00a020.000');
  });

  it('cuenta los saldos en singular y plural', () => {
    expect(writtenOffFooter(3, 3)).toBe('3 saldos perdidos · lo más reciente primero. Toca uno para ver el motivo y deshacer.');
    expect(writtenOffFooter(1, 1)).toBe('1 saldo perdido · lo más reciente primero. Toca uno para ver el motivo y deshacer.');
  });

  it('el administrador no ve cómo deshacer', () => {
    expect(writtenOffFooter(3, 3, false)).toBe('3 saldos perdidos · lo más reciente primero.');
  });

  it('dice por qué está vacía según quien mira', () => {
    expect(writtenOffEmpty({ owner: true, store: null, searching: null }).title).toBe('No has dado ningún saldo por perdido');
    expect(writtenOffEmpty({ owner: false, store: { id: 's1', name: 'Tienda Norte' }, searching: null })).toEqual({
      title: 'No hay saldos perdidos en Tienda Norte',
      hint: 'Solo el propietario puede dar un saldo por perdido.',
    });
    expect(writtenOffEmpty({ owner: true, store: null, searching: 'Luis' }).title).toBe('Ningún saldo perdido coincide con «Luis»');
  });
});
