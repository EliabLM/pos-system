import { describe, expect, it } from 'vitest';

import { creditWarningOf, creditWarningState, creditWarningText } from './credit-warning';

const spaced = (text: string) => text.replace(/\u00a0/g, ' ');

describe('el texto del aviso al fiar', () => {
  it('con lo vencido y lo perdido dice los dos montos', () => {
    const text = creditWarningText({ overdue: 120000, lost: 80000, store: null }, false);
    expect(spaced(text.title)).toBe('Debe $ 120.000 vencidos y tiene $ 80.000 perdidos.');
    expect(text.hint).toBe('Puedes seguir con la venta.');
  });

  it('solo vencido o solo perdido dice solo ese monto', () => {
    expect(spaced(creditWarningText({ overdue: 120000, lost: 0, store: null }, false).title)).toBe('Debe $ 120.000 vencidos.');
    expect(spaced(creditWarningText({ overdue: 0, lost: 80000, store: null }, false).title)).toBe('Tiene $ 80.000 perdidos.');
  });

  it('el administrador oye la tienda y la venta a aprobación lo dice', () => {
    const text = creditWarningText({ overdue: 80000, lost: 0, store: { id: 's1', name: 'Tienda Centro' } }, true);
    expect(spaced(text.title)).toBe('Debe $ 80.000 vencidos en Tienda Centro.');
    expect(text.hint).toBe('Puedes enviarla a aprobación igual.');
  });
});

describe('cuándo hay aviso', () => {
  it('sin nada vencido ni perdido no hay aviso', () => {
    expect(creditWarningOf({ overdue: 0, lost: 0, store: null })).toBeNull();
    expect(creditWarningOf(undefined)).toBeNull();
  });

  const base = { credit: true, customerId: 'c1', isLoading: false, isError: false, data: { overdue: 1, lost: 0, store: null } };

  it('solo se revisa a crédito y con cliente', () => {
    expect(creditWarningState({ ...base, credit: false })).toBe('none');
    expect(creditWarningState({ ...base, customerId: null })).toBe('none');
  });

  it('revisando, con aviso, sin deuda y con error', () => {
    expect(creditWarningState({ ...base, isLoading: true, data: undefined })).toBe('checking');
    expect(creditWarningState(base)).toBe('warning');
    expect(creditWarningState({ ...base, data: { overdue: 0, lost: 0, store: null } })).toBe('none');
    expect(creditWarningState({ ...base, isError: true, data: undefined })).toBe('error');
  });
});
