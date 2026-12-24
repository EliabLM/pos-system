import assert from 'node:assert/strict';
import { test } from 'node:test';
import { installmentNote, planDescription, planErrors, planPreview } from './payment-plan';

const TODAY = '2026-12-24';
const plain = (value: string) => value.replace(/\s/g, ' ');
const day = (value: string) => value;

test('el plan se describe con su cuota, su frecuencia y su primera fecha', () => {
  assert.equal(
    plain(planDescription({ frequency: 'WEEKLY', installmentAmount: 600_000, firstDate: '2026-12-19' }, day)),
    '$ 600.000 cada semana desde el 2026-12-19. La última cuota es lo que reste.',
  );
  assert.equal(
    plain(planDescription({ frequency: 'BIWEEKLY', installmentAmount: 500_000, firstDate: '2027-01-01' }, day)),
    '$ 500.000 cada 15 días desde el 2027-01-01. La última cuota es lo que reste.',
  );
  assert.equal(
    plain(planDescription({ frequency: 'MONTHLY', installmentAmount: 1_000_000, firstDate: '2027-01-31' }, day)),
    '$ 1.000.000 cada mes desde el 2027-01-31. La última cuota es lo que reste.',
  );
  assert.equal(
    planDescription({ frequency: 'ONCE', installmentAmount: null, firstDate: '2027-01-15' }, day),
    'Todo el saldo en una sola fecha: el 2027-01-15.',
  );
});

test('la vista previa cubre el saldo de hoy y la última cuota es lo que reste', () => {
  assert.deepEqual(planPreview({ frequency: 'WEEKLY', installmentAmount: 600_000, firstDate: '2026-12-19' }, 2_120_000), [
    { dueDate: '2026-12-19', amount: 600_000 },
    { dueDate: '2026-12-26', amount: 600_000 },
    { dueDate: '2027-01-02', amount: 600_000 },
    { dueDate: '2027-01-09', amount: 320_000 },
  ]);
  assert.deepEqual(planPreview({ frequency: 'ONCE', installmentAmount: null, firstDate: '2027-01-15' }, 2_120_000), [
    { dueDate: '2027-01-15', amount: 2_120_000 },
  ]);
  assert.deepEqual(planPreview({ frequency: 'WEEKLY', installmentAmount: Number.NaN, firstDate: '2026-12-19' }, 2_120_000), []);
  assert.deepEqual(planPreview({ frequency: 'WEEKLY', installmentAmount: 600_000, firstDate: '' }, 2_120_000), []);
});

test('el plan pide la cuota (salvo una sola vez), la primera fecha y como mucho 120 cuotas', () => {
  assert.deepEqual(planErrors({ frequency: 'WEEKLY', installmentAmount: 600_000, firstDate: '2026-12-19' }, 2_120_000), {
    installmentAmount: null,
    firstDate: null,
  });
  assert.deepEqual(planErrors({ frequency: 'WEEKLY', installmentAmount: Number.NaN, firstDate: '' }, 2_120_000), {
    installmentAmount: 'Escribe un valor de cuota mayor a 0.',
    firstDate: 'Escoge la primera fecha.',
  });
  assert.deepEqual(planErrors({ frequency: 'ONCE', installmentAmount: Number.NaN, firstDate: '' }, 2_120_000), {
    installmentAmount: null,
    firstDate: 'Escoge la fecha de pago.',
  });
  assert.equal(
    planErrors({ frequency: 'WEEKLY', installmentAmount: 10_000, firstDate: TODAY }, 1_210_000).installmentAmount,
    'Serían más de 120 cuotas: sube el valor de la cuota.',
  );
});

test('cada cuota dice lo que importa: cuándo venció, cuánto le falta o que es la última', () => {
  const overdue = { number: 1, dueDate: '2026-12-19', amount: 600_000, pending: 600_000, status: 'OVERDUE' as const };
  assert.equal(installmentNote(overdue, { today: TODAY, last: false }), 'Venció hace 5 días');
  assert.equal(
    plain(installmentNote({ ...overdue, dueDate: '2026-12-23', pending: 200_000 }, { today: TODAY, last: false })),
    'Faltan $ 200.000 · venció hace 1 día',
  );
  assert.equal(
    installmentNote({ number: 4, dueDate: '2027-01-09', amount: 320_000, pending: 320_000, status: 'UPCOMING' }, { today: TODAY, last: true }),
    'Última: lo que reste',
  );
  assert.equal(
    plain(installmentNote({ number: 2, dueDate: '2026-12-26', amount: 600_000, pending: 400_000, status: 'UPCOMING' }, { today: TODAY, last: false })),
    'Faltan $ 400.000',
  );
  assert.equal(installmentNote({ number: 1, dueDate: '2026-12-19', amount: 600_000, pending: 0, status: 'PAID' }, { today: TODAY, last: false }), '');
});
