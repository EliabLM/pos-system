import { describe, expect, it } from 'vitest';

import {
  installmentNote,
  planDescription,
  planErrors,
  planPreview,
  reopenedInstallments,
  reopenedText,
  scheduleInstallments,
} from './payment-plan';

describe('cuotas de un plan', () => {
  it('la última cuota es lo que reste', () => {
    const rule = { frequency: 'WEEKLY', installmentAmount: 600_000, firstDate: '2026-12-19' } as const;
    expect(scheduleInstallments(rule, 2_120_000)).toEqual([
      { dueDate: '2026-12-19', amount: 600_000 },
      { dueDate: '2026-12-26', amount: 600_000 },
      { dueDate: '2027-01-02', amount: 600_000 },
      { dueDate: '2027-01-09', amount: 320_000 },
    ]);
  });

  it('quincenal son 15 días y mensual conserva el día o usa el último del mes', () => {
    const biweekly = { frequency: 'BIWEEKLY', installmentAmount: 100, firstDate: '2026-12-20' } as const;
    expect(scheduleInstallments(biweekly, 200).map((item) => item.dueDate)).toEqual(['2026-12-20', '2027-01-04']);
    const monthly = { frequency: 'MONTHLY', installmentAmount: 100, firstDate: '2027-01-31' } as const;
    expect(scheduleInstallments(monthly, 300).map((item) => item.dueDate)).toEqual([
      '2027-01-31',
      '2027-02-28',
      '2027-03-31',
    ]);
  });

  it('una sola vez es todo el saldo en una fecha', () => {
    expect(scheduleInstallments({ frequency: 'ONCE', installmentAmount: null, firstDate: '2027-01-15' }, 2_120_000)).toEqual([
      { dueDate: '2027-01-15', amount: 2_120_000 },
    ]);
  });
});

describe('vista previa y validación del plan', () => {
  it('muestra las cuotas con el saldo de hoy', () => {
    const draft = { frequency: 'WEEKLY', installmentAmount: 600_000, firstDate: '2026-12-19' } as const;
    expect(planPreview(draft, 2_120_000)).toHaveLength(4);
    expect(planPreview({ ...draft, firstDate: '' }, 2_120_000)).toEqual([]);
    expect(planPreview({ ...draft, installmentAmount: NaN }, 2_120_000)).toEqual([]);
  });

  it('no deja pasar de 120 cuotas y pide la cuota y la fecha', () => {
    const draft = { frequency: 'WEEKLY', installmentAmount: 1_000, firstDate: '2026-12-19' } as const;
    expect(planErrors(draft, 2_120_000).installmentAmount).toBe('Serían más de 120 cuotas: sube el valor de la cuota.');
    expect(planPreview(draft, 2_120_000)).toEqual([]);
    expect(planErrors({ ...draft, installmentAmount: NaN }, 100).installmentAmount).toBe(
      'Escribe un valor de cuota mayor a 0.',
    );
    expect(planErrors({ ...draft, firstDate: '' }, 100).firstDate).toBe('Escoge la primera fecha.');
    expect(planErrors({ frequency: 'ONCE', installmentAmount: null, firstDate: '' }, 100)).toEqual({
      installmentAmount: null,
      firstDate: 'Escoge la fecha de pago.',
    });
  });

  it('describe el plan', () => {
    const day = (value: string) => value;
    expect(planDescription({ frequency: 'WEEKLY', installmentAmount: 600_000, firstDate: '2026-12-19' }, day)).toMatch(
      /^\$\s600\.000 cada semana desde el 2026-12-19\. La última cuota es lo que reste\.$/,
    );
    expect(planDescription({ frequency: 'ONCE', installmentAmount: null, firstDate: '2027-01-15' }, day)).toBe(
      'Todo el saldo en una sola fecha: el 2027-01-15.',
    );
  });
});

describe('nota de cada cuota', () => {
  const today = '2026-12-24';
  it('una vencida dice hace cuántos días', () => {
    const overdue = { number: 1, dueDate: '2026-12-19', amount: 600_000, pending: 600_000, status: 'OVERDUE' } as const;
    expect(installmentNote(overdue, { today, last: false })).toBe('Venció hace 5 días');
    expect(installmentNote({ ...overdue, dueDate: '2026-12-23' }, { today, last: false })).toBe('Venció hace 1 día');
    expect(installmentNote({ ...overdue, pending: 200_000 }, { today, last: false })).toMatch(
      /^Faltan \$\s200\.000 · venció hace 5 días$/,
    );
  });

  it('la última por venir dice que es lo que reste y una pagada no dice nada', () => {
    const upcoming = { number: 4, dueDate: '2027-01-09', amount: 320_000, pending: 320_000, status: 'UPCOMING' } as const;
    expect(installmentNote(upcoming, { today, last: true })).toBe('Última: lo que reste');
    expect(installmentNote({ ...upcoming, status: 'PAID', pending: 0 }, { today, last: true })).toBe('');
  });
});

describe('qué cuota queda vencida al borrar un pago', () => {
  const purchase = {
    status: 'RECEIVED',
    total: 3_400_000,
    paymentStatus: 'OWING',
    plan: { frequency: 'WEEKLY', installmentAmount: 600_000, firstDate: '2026-12-19' },
    payments: [
      { id: 'p1', amount: 1_000_000, paymentDate: '2026-12-12' },
      { id: 'p2', amount: 600_000, paymentDate: '2026-12-24' },
    ],
    discounts: [{ amount: 280_000 }],
  } as const;
  const now = new Date('2026-12-24T15:00:00Z');

  it('al borrar el pago de la cuota del 19 dic, esa cuota vuelve a quedar vencida', () => {
    expect(reopenedInstallments(purchase, 'p2', now)).toEqual(['2026-12-19']);
    expect(reopenedText(['2026-12-19'], (value) => `d${value.slice(8)}`)).toBe('la cuota del d19 queda vencida otra vez');
  });

  it('borrar un pago anterior al plan no deja nada vencido', () => {
    expect(reopenedInstallments(purchase, 'p1', now)).toEqual([]);
  });

  it('sin plan no hay cuotas que reabrir', () => {
    expect(reopenedInstallments({ ...purchase, plan: null }, 'p2', now)).toEqual([]);
  });

  it('con varias cuotas las nombra todas', () => {
    expect(reopenedText(['2026-12-19', '2026-12-26'], (value) => value.slice(8))).toBe(
      'las cuotas del 19 y 26 quedan vencidas otra vez',
    );
    expect(reopenedText([], (value) => value)).toBe('');
  });
});
