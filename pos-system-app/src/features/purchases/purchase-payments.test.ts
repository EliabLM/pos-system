import { describe, expect, it } from 'vitest';

import {
  balanceAfterDelete,
  changedPayment,
  editLimit,
  listQueryOf,
  payableNow,
  paymentErrors,
  purchaseStateOf,
} from './purchase-payments';

const received = { status: 'RECEIVED', total: 3_400_000, paid: 1_000_000, balance: 2_120_000, paymentStatus: 'OWING' } as const;
const pending = { status: 'PENDING', total: 511_200, paid: 200_000, balance: 0, paymentStatus: null } as const;

describe('estado de una compra', () => {
  it('una pendiente no es deuda y una cancelada se dice cancelada', () => {
    expect(purchaseStateOf({ ...pending, overdue: 0 })).toEqual({ label: 'Pendiente', tone: 'neutral' });
    expect(purchaseStateOf({ status: 'CANCELLED', paymentStatus: null, overdue: 0 })).toEqual({
      label: 'Cancelada',
      tone: 'danger',
    });
  });

  it('una recibida es Pagada, Con saldo, Vencida o Sin datos de pago', () => {
    expect(purchaseStateOf({ ...received, paymentStatus: 'PAID', overdue: 0 }).label).toBe('Pagada');
    expect(purchaseStateOf({ ...received, overdue: 0 })).toEqual({ label: 'Con saldo', tone: 'warning' });
    expect(purchaseStateOf({ ...received, overdue: 600_000 })).toEqual({ label: 'Vencida', tone: 'danger' });
    expect(purchaseStateOf({ ...received, paymentStatus: 'NO_PAYMENT_DATA', overdue: 0 })).toEqual({
      label: 'Sin datos de pago',
      tone: 'muted',
    });
  });
});

describe('filtros de la lista', () => {
  it('cada filtro pide lo suyo a la API', () => {
    expect(listQueryOf('all')).toEqual({});
    expect(listQueryOf('pending')).toEqual({ status: 'PENDING' });
    expect(listQueryOf('received')).toEqual({ status: 'RECEIVED' });
    expect(listQueryOf('cancelled')).toEqual({ status: 'CANCELLED' });
    expect(listQueryOf('owing')).toEqual({ paymentStatus: 'OWING' });
    expect(listQueryOf('overdue')).toEqual({ overdue: 'true' });
  });
});

describe('cuánto se puede pagar', () => {
  it('una recibida paga hasta su saldo y una pendiente hasta el total menos los anticipos', () => {
    expect(payableNow(received)).toBe(2_120_000);
    expect(payableNow(pending)).toBe(311_200);
  });

  it('una cancelada o sin datos de pago no admite pagos', () => {
    expect(payableNow({ ...received, status: 'CANCELLED' })).toBeNull();
    expect(payableNow({ ...received, paymentStatus: 'NO_PAYMENT_DATA' })).toBeNull();
  });

  it('al editar, el tope es el saldo más el propio pago', () => {
    expect(editLimit(received, 600_000)).toBe(2_720_000);
    expect(editLimit(pending, 200_000)).toBe(511_200);
  });

  it('al borrar, el saldo vuelve a lo que era sin ese pago', () => {
    expect(balanceAfterDelete(received, 600_000)).toBe(2_720_000);
    expect(balanceAfterDelete(pending, 200_000)).toBe(511_200);
  });
});

describe('validar un pago', () => {
  const ok = { amount: 600_000, paymentDate: '2026-12-24', paymentMethodId: 'pm-1' };

  it('un pago bien escrito no tiene errores', () => {
    expect(paymentErrors(ok, 2_120_000, '2026-12-24')).toEqual({ amount: null, paymentDate: null, paymentMethodId: null });
  });

  it('el monto debe ser mayor que 0 y no pasar del saldo', () => {
    expect(paymentErrors({ ...ok, amount: NaN }, 2_120_000, '2026-12-24').amount).toBe('Escribe un monto mayor a 0.');
    expect(paymentErrors({ ...ok, amount: 0 }, 2_120_000, '2026-12-24').amount).toBe('Escribe un monto mayor a 0.');
    expect(paymentErrors({ ...ok, amount: 2_500_000 }, 2_120_000, '2026-12-24').amount).toMatch(
      /^No puede pasar del saldo: \$\s2\.120\.000\.$/,
    );
    expect(paymentErrors({ ...ok, amount: 2_120_000 }, 2_120_000, '2026-12-24').amount).toBeNull();
  });

  it('la fecha puede ser pasada pero nunca futura', () => {
    expect(paymentErrors({ ...ok, paymentDate: '2026-12-27' }, 1, '2026-12-24').paymentDate).toBe(
      'La fecha no puede ser futura.',
    );
    expect(paymentErrors({ ...ok, paymentDate: '2026-12-01' }, 1_000_000, '2026-12-24').paymentDate).toBeNull();
    expect(paymentErrors({ ...ok, paymentDate: '' }, 1, '2026-12-24').paymentDate).toBe('Escoge la fecha del pago.');
  });

  it('pide el medio de pago', () => {
    expect(paymentErrors({ ...ok, paymentMethodId: '' }, 1_000_000, '2026-12-24').paymentMethodId).toBe(
      'Escoge el medio de pago.',
    );
  });
});

describe('qué cambió al editar un pago', () => {
  const payment = {
    amount: 600_000,
    paymentDate: '2026-12-24',
    paymentMethod: { id: 'pm-cash' },
    notes: 'Cuota del 19 dic',
  };
  const same = { amount: 600_000, paymentDate: '2026-12-24', paymentMethodId: 'pm-cash', notes: 'Cuota del 19 dic' };

  it('sin cambios no manda nada', () => {
    expect(changedPayment(payment, same)).toEqual({});
  });

  it('manda solo los campos que cambian', () => {
    expect(changedPayment(payment, { ...same, amount: 400_000 })).toEqual({ amount: 400_000 });
    expect(changedPayment(payment, { ...same, paymentMethodId: 'pm-tr', notes: '  ' })).toEqual({
      paymentMethodId: 'pm-tr',
      notes: null,
    });
  });
});
