import assert from 'node:assert/strict';
import { test } from 'node:test';
import { coverFooter, coverLabel, overdueAgo, preferredMethod, shownCovers, hiddenCoversText, interestOnlyWindow, visibleInstallments } from './loan-installments';
import { formatLoanMoney } from './loan-format';
import { paymentErrors } from './loan-payments';

const installment = (number: number, status: 'PAID' | 'OVERDUE' | 'UPCOMING') => ({ number, status });

test('muestra la última pagada y las cinco que siguen', () => {
  const list = [
    ...Array.from({ length: 20 }, (_, index) => installment(index + 1, 'PAID')),
    installment(21, 'OVERDUE'),
    installment(22, 'OVERDUE'),
    ...Array.from({ length: 38 }, (_, index) => installment(index + 23, 'UPCOMING')),
  ];
  assert.deepEqual(visibleInstallments(list).map((item) => item.number), [20, 21, 22, 23, 24, 25]);
});

test('sin cuotas pagadas empieza por la primera, y si todas están pagadas muestra las últimas', () => {
  const fresh = Array.from({ length: 12 }, (_, index) => installment(index + 1, 'UPCOMING'));
  assert.deepEqual(visibleInstallments(fresh).map((item) => item.number), [1, 2, 3, 4, 5, 6]);
  const done = Array.from({ length: 12 }, (_, index) => installment(index + 1, 'PAID'));
  assert.deepEqual(visibleInstallments(done).map((item) => item.number), [7, 8, 9, 10, 11, 12]);
});

test('dice hace cuánto venció', () => {
  assert.equal(overdueAgo('2026-12-23', '2026-12-24'), 'Venció ayer');
  assert.equal(overdueAgo('2026-12-22', '2026-12-24'), 'Venció hace 2 días');
});

const cover = (dueDate: string, covered: number, pending: number, status: 'OVERDUE' | 'UPCOMING') => ({
  number: 1,
  dueDate,
  covered,
  pending,
  status,
});

test('Cubre dice qué cuota paga y cómo queda', () => {
  const today = '2026-12-24';
  assert.equal(coverLabel(cover('2026-12-22', 20_000, 0, 'OVERDUE'), today, 1), '22 dic 2026 · la más vieja sin pagar');
  assert.equal(coverLabel(cover('2026-12-22', 20_000, 0, 'OVERDUE'), today, 3), '22 dic 2026 · vencida');
  assert.equal(coverLabel(cover('2026-12-24', 20_000, 0, 'UPCOMING'), today, 3), '24 dic 2026 · hoy');
  assert.equal(coverLabel(cover('2026-12-25', 20_000, 0, 'UPCOMING'), today, 3), '25 dic 2026 · por venir');
  assert.equal(coverLabel(cover('2026-12-22', 10_000, 10_000, 'OVERDUE'), today, 1), '22 dic 2026 · la mitad');
  assert.equal(coverLabel(cover('2026-12-22', 5_000, 15_000, 'OVERDUE'), today, 1), '22 dic 2026 · una parte');
});

test('el pie dice lo que queda de la cuota o que quedas al día', () => {
  const plain = (text: string | null) => text?.replace(/\s/g, ' ') ?? null;
  assert.equal(
    plain(coverFooter([cover('2026-12-22', 10_000, 10_000, 'OVERDUE')], 40_000)),
    'Quedan $ 10.000 pendientes de esa cuota; sigue vencida.',
  );
  assert.equal(
    coverFooter([cover('2026-12-22', 20_000, 0, 'OVERDUE'), cover('2026-12-23', 20_000, 0, 'OVERDUE'), cover('2026-12-24', 20_000, 0, 'UPCOMING')], 40_000),
    'Quedas al día.',
  );
  assert.equal(coverFooter([cover('2026-12-22', 20_000, 0, 'OVERDUE')], 40_000), null);
});

test('la mora de la última cuota pasa si va en intereses; el capital nunca pasa del que debes', () => {
  const draft = { amount: 25_000, interest: 8_333, paymentDate: '2026-12-26', paymentMethodId: 'cash', notes: '' };
  assert.equal(paymentErrors(draft, 16_667, '2026-12-26').amount, null);
  assert.match(paymentErrors({ ...draft, interest: 3_333 }, 16_667, '2026-12-26').amount ?? '', /capital/);
});

test('Pagar cuota propone el medio del último pago, o el de la entrada, si sigue activo', () => {
  const options = [{ id: 'cash' }, { id: 'nequi' }];
  const entry = { paymentMethod: { id: 'cash' } };
  assert.equal(preferredMethod({ payments: [{ paymentMethod: { id: 'nequi' } }], disbursement: entry }, options), 'nequi');
  assert.equal(preferredMethod({ payments: [{ paymentMethod: { id: 'viejo' } }], disbursement: entry }, options), 'cash');
  assert.equal(preferredMethod({ payments: [], disbursement: null }, options), '');
});

test('si el pago cubre muchas cuotas, muestra tres y resume el resto', () => {
  const covers = ['2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26'].map((dueDate) => ({
    dueDate, covered: 20000, pending: 0, status: 'OVERDUE' as const,
  }));
  assert.equal(shownCovers(covers).length, 3);
  assert.equal(hiddenCoversText(covers), `Y 2 cuotas más, hasta el 26 dic 2026: ${formatLoanMoney(40000)}.`);
  assert.equal(shownCovers(covers.slice(0, 4)).length, 4);
  assert.equal(hiddenCoversText(covers.slice(0, 4)), null);
});

test('si el pago deja el capital en cero, Cubre dice que el préstamo queda pagado', () => {
  const last = { dueDate: '2026-12-01', covered: 400_000, pending: 0, status: 'OVERDUE' as const };
  assert.equal(coverFooter([last], 400_000, true), 'El préstamo queda pagado.');
  assert.equal(coverFooter([last], 400_000, false), 'Quedas al día.');
});

test('solo intereses: con muchas cuotas muestra tres desde la última pagada, cuántas faltan por mostrar y la última con el capital', () => {
  const rows = [
    ...Array.from({ length: 1 }, (_, index) => ({ number: index + 1, status: 'PAID' })),
    ...Array.from({ length: 5 }, (_, index) => ({ number: index + 2, status: 'UPCOMING' })),
    { number: 7, status: 'UPCOMING' },
  ];
  const window = interestOnlyWindow(rows);
  assert.deepEqual(window.rows.map((row) => row.number), [1, 2, 3, 7]);
  assert.equal(window.hiddenBeforeLast, 3);
});

test('solo intereses: con pocas cuotas las muestra todas', () => {
  const rows = [{ number: 1, status: 'PAID' }, { number: 2, status: 'UPCOMING' }];
  assert.deepEqual(interestOnlyWindow(rows), { rows, hiddenBeforeLast: 0 });
});
