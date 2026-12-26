import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  emptyPlanDraft,
  installmentProposal,
  planDraftErrors,
  planPreview,
  planRequest,
  planSummaryText,
  withFrequency,
  withLoanDate,
  withSuggestedInstallment,
  type PlanDraft,
} from './loan-plan-draft';

const plain = (text: string) => text.replace(/\s/g, ' ');

const daily: PlanDraft = {
  enabled: true,
  frequency: 'DAILY',
  installments: 60,
  monthlyRate: 10,
  installmentAmount: 20_000,
  firstDate: '2026-12-02',
  amountTouched: false,
};

test('sin plan, la primera fecha es el día siguiente al préstamo y la mensual, un mes después', () => {
  assert.deepEqual(emptyPlanDraft('2026-12-01'), {
    enabled: false,
    frequency: 'MONTHLY',
    installments: NaN,
    monthlyRate: NaN,
    installmentAmount: NaN,
    firstDate: '2027-01-01',
    amountTouched: false,
  });
  assert.equal(withFrequency(emptyPlanDraft('2026-12-01'), 'DAILY', '2026-12-01').firstDate, '2026-12-02');
});

test('con la tasa, POS calcula la cuota: $1.000.000 al 10 % y 60 días son $20.000', () => {
  const draft = withSuggestedInstallment({ ...daily, installmentAmount: NaN }, 1_000_000);
  assert.equal(draft.installmentAmount, 20_000);
});

test('si el propietario corrigió la cuota, la tasa ya no la cambia', () => {
  const draft = withSuggestedInstallment({ ...daily, installmentAmount: 21_000, amountTouched: true }, 1_000_000);
  assert.equal(draft.installmentAmount, 21_000);
});

test('antes de guardar muestra el total, los intereses y el reparto propuesto', () => {
  assert.deepEqual(planPreview(daily, 1_000_000), {
    total: 1_200_000,
    interest: 200_000,
    installmentCapital: 16_667,
    installmentInterest: 3_333,
    lastInstallment: 20_000,
    lastDate: '2027-01-30',
  });
  assert.equal(
    plain(planSummaryText(daily, 1_000_000) ?? ''),
    '$ 200.000 de intereses · 60 cuotas de $ 20.000, del 2 dic 2026 al 30 ene 2027. Cada una: $ 16.667 de capital y $ 3.333 de intereses.',
  );
});

test('marca devolver menos que el capital en el número de cuotas', () => {
  const errors = planDraftErrors({ ...daily, installmentAmount: 15_000 }, 1_000_000, '2026-12-01');
  assert.equal(errors.installments, 'Con estas cuotas devuelves menos que el capital.');
  assert.equal(planPreview({ ...daily, installmentAmount: 15_000 }, 1_000_000)?.total, 900_000);
});

test('pide las cuotas, el valor y la fecha, y nada si no hay plan', () => {
  const errors = planDraftErrors({ ...daily, installments: NaN, installmentAmount: NaN, firstDate: '' }, 1_000_000, '2026-12-01');
  assert.deepEqual(errors, {
    installments: 'Escribe el número de cuotas.',
    installmentAmount: 'Escribe el valor de la cuota.',
    firstDate: 'Escoge la primera fecha.',
    monthlyRate: null,
  });
  assert.deepEqual(planDraftErrors({ ...daily, enabled: false, installments: NaN }, 1_000_000, '2026-12-01'), {
    installments: null,
    installmentAmount: null,
    firstDate: null,
    monthlyRate: null,
  });
});

test('la petición lleva la tasa solo si se escribió', () => {
  assert.deepEqual(planRequest(daily), {
    frequency: 'DAILY',
    installments: 60,
    installmentAmount: 20_000,
    firstDate: '2026-12-02',
    monthlyRate: 10,
  });
  assert.equal(planRequest({ ...daily, monthlyRate: NaN })?.monthlyRate, null);
  assert.equal(planRequest({ ...daily, enabled: false }), null);
});

test('Pagar cuota propone el capital y los intereses de las cuotas que cubre', () => {
  const loan = {
    principal: 1_000_000,
    outstanding: 666_660,
    plan: { ...daily, total: 1_200_000, monthlyRate: 10, paid: 400_000 },
  };
  assert.deepEqual(installmentProposal(loan, 60_000, '2026-12-24'), {
    capital: 50_001,
    interest: 9_999,
    covers: [
      { number: 21, dueDate: '2026-12-22', covered: 20_000, pending: 0, status: 'OVERDUE' },
      { number: 22, dueDate: '2026-12-23', covered: 20_000, pending: 0, status: 'OVERDUE' },
      { number: 23, dueDate: '2026-12-24', covered: 20_000, pending: 0, status: 'UPCOMING' },
    ],
  });
});

test('si cambia la fecha del préstamo, la primera fecha propuesta la sigue; la escrita a mano se queda', () => {
  const proposed = emptyPlanDraft('2026-12-26');
  assert.equal(withLoanDate(proposed, '2026-12-26', '2026-12-01').firstDate, '2027-01-01');
  assert.equal(withLoanDate({ ...proposed, firstDate: '2027-02-15' }, '2026-12-26', '2026-12-01').firstDate, '2027-02-15');
});
