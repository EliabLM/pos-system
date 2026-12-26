import { describe, expect, it } from 'vitest';

import {
  newPaymentIds,
  owingSummary,
  receiveBody,
  receiveErrors,
  receivedMessage,
  receiveDay,
  receivesPayment,
  type ReceiveDraft,
} from './receive-payment';

const plain = (value: string) => value.replace(/\s/g, ' ');
const day = (value: string) => value;

const owing = (patch: Partial<ReceiveDraft> = {}): ReceiveDraft => ({
  mode: 'owing',
  methodId: 'cash',
  initial: null,
  plan: null,
  ...patch,
});
const plan = { frequency: 'WEEKLY' as const, installmentAmount: 100_000, firstDate: '2026-12-31' };

describe('lo que se envía al recibir', () => {
  it('pagada completa envía solo el medio de pago: el servidor cobra lo que falta', () => {
    expect(receiveBody({ mode: 'full', methodId: 'cash', initial: null, plan: null })).toEqual({
      payment: { paymentMethodId: 'cash' },
    });
  });

  it('queda debiendo sin pago ni plan no envía nada', () => {
    expect(receiveBody(owing())).toBeUndefined();
  });

  it('queda debiendo con pago inicial y plan envía los dos', () => {
    expect(receiveBody(owing({ initial: { amount: 111_200, methodId: 'transfer' }, plan }))).toEqual({
      payment: { paymentMethodId: 'transfer', amount: 111_200 },
      plan: { frequency: 'WEEKLY', installmentAmount: 100_000, firstDate: '2026-12-31' },
    });
  });

  it('un plan de una sola vez no envía valor de cuota', () => {
    expect(receiveBody(owing({ plan: { frequency: 'ONCE', installmentAmount: null, firstDate: '2027-01-15' } }))).toEqual({
      plan: { frequency: 'ONCE', firstDate: '2027-01-15' },
    });
  });

  it('con los anticipos cubriendo todo no se envía nada, aunque el borrador tenga algo', () => {
    expect(receiveBody({ mode: 'full', methodId: 'cash', initial: null, plan: null }, 0)).toBeUndefined();
    expect(receiveBody(owing({ initial: { amount: 1, methodId: 'cash' }, plan }), 0)).toBeUndefined();
  });
});

describe('lo que se valida al recibir', () => {
  it('pagada completa exige el medio de pago', () => {
    expect(receiveErrors({ mode: 'full', methodId: '', initial: null, plan: null }, 311_200).method).toBe('Escoge el medio de pago.');
    expect(receiveErrors({ mode: 'full', methodId: 'cash', initial: null, plan: null }, 311_200).method).toBeNull();
  });

  it('el pago inicial no puede pasar de lo que falta', () => {
    const errors = receiveErrors(owing({ initial: { amount: 400_000, methodId: 'transfer' } }), 311_200);
    expect(plain(errors.initialAmount ?? '')).toBe('No puede pasar de lo que falta: $ 311.200.');
    expect(receiveErrors(owing({ initial: { amount: 311_200, methodId: 'transfer' } }), 311_200).initialAmount).toBeNull();
    expect(receiveErrors(owing({ initial: { amount: NaN, methodId: 'transfer' } }), 311_200).initialAmount).toBe(
      'Escribe el monto del pago inicial.',
    );
    expect(receiveErrors(owing({ initial: { amount: 1, methodId: '' } }), 311_200).initialMethod).toBe('Escoge el medio de pago.');
  });

  it('el plan cubre lo que queda después del pago inicial: con el pago inicial completo no hay plan', () => {
    const full = receiveErrors(owing({ initial: { amount: 311_200, methodId: 'cash' }, plan }), 311_200);
    expect(full.plan).toBe('El pago inicial cubre todo lo que falta: no queda saldo para un plan.');
    const ok = receiveErrors(owing({ initial: { amount: 111_200, methodId: 'cash' }, plan }), 311_200);
    expect(ok.plan).toBeNull();
    expect(ok.installmentAmount).toBeNull();
  });

  it('el plan valida cuota, primera fecha y el tope de cuotas sobre lo que queda', () => {
    expect(receiveErrors(owing({ plan: { ...plan, installmentAmount: NaN } }), 311_200).installmentAmount).toBe(
      'Escribe un valor de cuota mayor a 0.',
    );
    expect(receiveErrors(owing({ plan: { ...plan, firstDate: '' } }), 311_200).firstDate).toBe('Escoge la primera fecha.');
    expect(receiveErrors(owing({ plan: { ...plan, installmentAmount: 1_000 } }), 311_200).installmentAmount).toBe(
      'Serían más de 120 cuotas: sube el valor de la cuota.',
    );
  });
});

describe('lo que dice el resumen', () => {
  it('cuánto quedas debiendo y en cuántas cuotas', () => {
    const summary = owingSummary(owing({ initial: { amount: 111_200, methodId: 'cash' }, plan }), 311_200, day);
    expect(plain(summary?.title ?? '')).toBe('Quedas debiendo $ 200.000 en 2 cuotas');
    expect(summary?.rows.map((row) => [row.date, plain(row.amount)])).toEqual([
      ['2026-12-31', '$ 100.000'],
      ['2027-01-07', '$ 100.000'],
    ]);
    expect(plain(owingSummary(owing(), 311_200, day)?.title ?? '')).toBe('Quedas debiendo $ 311.200');
    expect(owingSummary(owing(), 311_200, day)?.rows).toEqual([]);
    expect(owingSummary(owing({ initial: { amount: 311_200, methodId: 'cash' } }), 311_200, day)).toBeNull();
    expect(owingSummary({ mode: 'full', methodId: 'cash', initial: null, plan: null }, 311_200, day)).toBeNull();
  });

  it('con muchas cuotas muestra las primeras tres y cuenta el resto', () => {
    const summary = owingSummary(owing({ plan: { ...plan, installmentAmount: 50_000 } }), 311_200, day);
    expect(plain(summary?.title ?? '')).toBe('Quedas debiendo $ 311.200 en 7 cuotas');
    expect(summary?.rows).toHaveLength(3);
    expect(summary?.more).toBe(4);
  });

  it('el aviso al terminar dice qué quedó debiendo', () => {
    const base = {
      balance: 200_000,
      paymentStatus: 'OWING' as const,
      nextInstallment: { dueDate: '2026-12-31' },
      installments: [{}, {}],
    };
    expect(plain(receivedMessage(base, day))).toBe('Quedas debiendo $ 200.000 en 2 cuotas; la primera el 2026-12-31.');
    expect(plain(receivedMessage({ balance: 311_200, paymentStatus: 'OWING', nextInstallment: null, installments: [] }, day))).toBe(
      'Quedas debiendo $ 311.200.',
    );
    expect(receivedMessage({ balance: 0, paymentStatus: 'PAID', nextInstallment: null, installments: [] }, day)).toBe(
      'La compra quedó pagada.',
    );
  });

  it('el día omite el año cuando es el de hoy', () => {
    expect(receiveDay('2026-12-31', '2026-12-24')).toBe('31 dic');
    expect(receiveDay('2027-01-07', '2026-12-24')).toBe('7 ene 2027');
  });
});

describe('cuándo la recepción crea un pago', () => {
  it('pagada completa crea el pago de hoy', () => {
    expect(receivesPayment({ mode: 'full', methodId: 'cash', initial: null, plan: null }, 311_200)).toBe(true);
  });

  it('queda debiendo con pago inicial lo crea; solo con plan o sin nada, no', () => {
    expect(receivesPayment(owing({ initial: { amount: 111_200, methodId: 'transfer' } }), 311_200)).toBe(true);
    expect(receivesPayment(owing({ plan }), 311_200)).toBe(false);
    expect(receivesPayment(owing(), 311_200)).toBe(false);
  });

  it('si los anticipos ya cubren el total no hay pago nuevo', () => {
    expect(receivesPayment({ mode: 'full', methodId: 'cash', initial: null, plan: null }, 0)).toBe(false);
  });
});

describe('qué pagos creó la recepción', () => {
  it('son los que no estaban antes, con los anticipos intactos', () => {
    const before = [{ id: 'sp-9' }];
    const after = [{ id: 'sp-9' }, { id: 'sp-r1' }];
    expect(newPaymentIds(before, after)).toEqual(['sp-r1']);
  });

  it('sin pago nuevo no hay ninguno', () => {
    expect(newPaymentIds([{ id: 'sp-9' }], [{ id: 'sp-9' }])).toEqual([]);
  });
});
