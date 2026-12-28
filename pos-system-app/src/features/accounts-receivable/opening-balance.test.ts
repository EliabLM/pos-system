import { describe, expect, it } from 'vitest';

import {
  changedBalance,
  createdText,
  deleteText,
  dueDateHint,
  hasErrors,
  newCustomerBody,
  notedText,
  openingBalanceErrors,
  splitDocument,
  splitFullName,
} from './opening-balance';

const draft = { customerId: 'c-1', newCustomer: null, storeId: 's-1', amount: 150_000, dueDate: '2027-01-15' };

describe('splitFullName', () => {
  it('toma la primera palabra como nombre y el resto como apellido', () => {
    expect(splitFullName('  Pedro   Vargas Ríos ')).toEqual({ firstName: 'Pedro', lastName: 'Vargas Ríos' });
  });

  it('pide nombre y apellido', () => {
    expect(splitFullName('Pedro')).toBeNull();
    expect(splitFullName('   ')).toBeNull();
  });
});

describe('splitDocument', () => {
  it('separa el tipo y quita puntos y espacios del número', () => {
    expect(splitDocument('CC 1.143.880.214')).toEqual({ documentType: 'CC', document: '1143880214' });
    expect(splitDocument('nit 900.123.456')).toEqual({ documentType: 'NIT', document: '900123456' });
  });

  it('sin tipo asume cédula y vacío no manda nada', () => {
    expect(splitDocument('22.614.507')).toEqual({ documentType: 'CC', document: '22614507' });
    expect(splitDocument('  ')).toEqual({ documentType: null, document: null });
  });
});

describe('newCustomerBody', () => {
  it('arma el cliente nuevo con documento y celular opcionales', () => {
    expect(newCustomerBody({ name: 'Pedro Vargas', document: 'CC 1.143.880.214', phone: ' 312 774 0951 ' })).toEqual({
      firstName: 'Pedro',
      lastName: 'Vargas',
      documentType: 'CC',
      document: '1143880214',
      phone: '312 774 0951',
    });
    expect(newCustomerBody({ name: 'Pedro Vargas', document: '', phone: '' })).toEqual({
      firstName: 'Pedro',
      lastName: 'Vargas',
      documentType: null,
      document: null,
      phone: null,
    });
  });

  it('sin apellido no hay cliente', () => {
    expect(newCustomerBody({ name: 'Pedro', document: '', phone: '' })).toBeNull();
  });
});

describe('openingBalanceErrors', () => {
  it('un formulario completo no tiene errores', () => {
    expect(hasErrors(openingBalanceErrors(draft))).toBe(false);
  });

  it('dice qué falta con los textos del Design', () => {
    expect(openingBalanceErrors({ customerId: null, newCustomer: null, storeId: '', amount: NaN, dueDate: '' })).toEqual({
      customer: 'Escoge un cliente o créalo aquí mismo.',
      name: null,
      store: 'Escoge la tienda donde le fió.',
      amount: 'Escribe un monto mayor que 0.',
      dueDate: 'Escribe cuándo vence.',
    });
  });

  it('un monto en cero no pasa y un cliente nuevo pide nombre y apellido', () => {
    const errors = openingBalanceErrors({ ...draft, customerId: null, newCustomer: { name: 'Pedro', document: '', phone: '' }, amount: 0 });
    expect(errors.amount).toBe('Escribe un monto mayor que 0.');
    expect(errors.name).toBe('Escribe el nombre y el apellido.');
    expect(errors.customer).toBeNull();
  });
});

describe('dueDateHint', () => {
  it('avisa cuando ya pasó y desde cuándo sale vencido', () => {
    expect(dueDateHint('2026-12-10', '2026-12-28')).toBe('Ya pasó: saldrá vencido desde el 10 dic.');
  });

  it('con fecha futura o vacía recuerda que puede ser pasada', () => {
    expect(dueDateHint('2027-01-15', '2026-12-28')).toBe('Puede ser pasada: entonces sale vencido.');
    expect(dueDateHint('', '2026-12-28')).toBe('Puede ser pasada: entonces sale vencido.');
  });
});

describe('changedBalance', () => {
  const balance = { customer: { id: 'c-1' }, store: { id: 's-1' }, amount: 150_000, dueDate: '2027-01-15', notes: 'Fiado' };
  const same = { customerId: 'c-1', storeId: 's-1', amount: 150_000, dueDate: '2027-01-15', notes: 'Fiado' };

  it('sin cambios no manda nada', () => {
    expect(changedBalance(balance, same)).toEqual({});
  });

  it('manda solo lo que cambió', () => {
    expect(changedBalance(balance, { ...same, amount: 120_000, dueDate: '2026-12-20' })).toEqual({ amount: 120_000, dueDate: '2026-12-20' });
  });

  it('borrar la nota la manda como null', () => {
    expect(changedBalance(balance, { ...same, notes: '  ' })).toEqual({ notes: null });
  });
});

describe('textos', () => {
  it('createdText y deleteText usan las cifras', () => {
    expect(createdText({ amount: 150_000, dueDate: '2027-01-15' })).toMatch(/^Saldo inicial anotado: \$\s?150\.000, vence el 15 ene\.$/);
    expect(deleteText(150_000)).toMatch(/^Deja de contar en Cuentas por cobrar: ya no debe estos \$\s?150\.000\. Queda en la Bitácora\.$/);
  });

  it('notedText dice el día en Colombia y quién lo anotó', () => {
    expect(notedText({ createdAt: '2026-12-20T15:00:00.000Z', createdBy: { name: 'Luisa' } })).toBe('20 dic · Luisa');
  });
});
