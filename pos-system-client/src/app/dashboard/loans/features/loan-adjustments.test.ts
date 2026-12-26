import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  adjustmentErrors,
  adjustmentRequest,
  emptyAdjustmentDraft,
  leftAfter,
  remainingPlanDraft,
  undoPlanDraft,
  type AdjustmentDraft,
} from './loan-adjustments';

const today = '2026-12-24';
const plain = (text: string | null) => text?.replace(/\s/g, ' ') ?? null;

const exampleB = {
  outstanding: 666_660,
  planCapital: 1_000_000,
  plan: {
    kind: 'EQUAL' as const,
    finalDate: null,
    frequency: 'DAILY' as const,
    installments: 60,
    installmentAmount: 20_000,
    total: 1_200_000,
    firstDate: '2026-12-02',
    monthlyRate: 10,
    capital: 1_000_000,
    installmentCapital: 16_667,
    nextInstallment: { number: 21, dueDate: '2026-12-22', pending: 20_000 },
  },
};

const exampleC = {
  outstanding: 10_000_000,
  planCapital: 10_000_000,
  plan: {
    kind: 'INTEREST_ONLY' as const,
    finalDate: '2027-06-02',
    frequency: 'MONTHLY' as const,
    installments: 7,
    installmentAmount: 300_000,
    total: 12_100_000,
    firstDate: '2026-12-02',
    monthlyRate: null,
    capital: 10_000_000,
    installmentCapital: 0,
    nextInstallment: { number: 2, dueDate: '2027-01-02', pending: 300_000 },
  },
};

const abono: AdjustmentDraft = { ...emptyAdjustmentDraft(today), amount: 300_000, paymentMethodId: 'nequi' };

test('lo que queda de capital es lo que debes menos el abono o la rebaja', () => {
  assert.equal(leftAfter(666_660, 300_000), 366_660);
  assert.equal(leftAfter(666_660, NaN), 666_660);
  assert.equal(leftAfter(666_660, 666_660), 0);
});

test('ejemplo B: tras un abono de $300.000 propone 22 cuotas de $20.000 desde la cuota sin pagar más vieja', () => {
  const draft = remainingPlanDraft(exampleB, 366_660, today);

  assert.equal(draft.kind, 'EQUAL');
  assert.equal(draft.frequency, 'DAILY');
  assert.equal(draft.installments, 22);
  assert.equal(draft.installmentAmount, 20_000);
  assert.equal(draft.firstDate, '2026-12-22');
  assert.ok(Number.isNaN(draft.monthlyRate));
});

test('tras una rebaja de $100.000 propone 34 cuotas', () => {
  assert.equal(remainingPlanDraft(exampleB, 566_660, today).installments, 34);
});

test('solo intereses: los intereses bajan en proporción al capital y conserva la fecha final', () => {
  const draft = remainingPlanDraft(exampleC, 8_000_000, today);

  assert.equal(draft.kind, 'INTEREST_ONLY');
  assert.equal(draft.installmentAmount, 240_000);
  assert.equal(draft.finalDate, '2027-06-02');
  assert.equal(draft.firstDate, '2027-01-02');
});

test('sin cuota pendiente propone empezar hoy', () => {
  const draft = remainingPlanDraft({ ...exampleB, plan: { ...exampleB.plan, nextInstallment: null } }, 366_660, today);
  assert.equal(draft.firstDate, today);
});

test('borrar un abono que pide plan propone el vigente sobre el capital que vuelve a deberse', () => {
  const current = { ...exampleB.plan, installments: 22, firstDate: '2026-12-22', capital: 366_660 };
  const draft = undoPlanDraft(current, 666_660);

  assert.equal(draft.installments, 40);
  assert.equal(draft.firstDate, '2026-12-22');
});

test('el abono pide monto, medio y fecha que no sea futura, y no pasa de lo que debes', () => {
  assert.deepEqual(adjustmentErrors(abono, 'prepayment', 666_660, today), {
    amount: null,
    paymentDate: null,
    paymentMethodId: null,
    reason: null,
  });
  const wrong = adjustmentErrors(
    { ...abono, amount: 700_000, paymentDate: '2026-12-25', paymentMethodId: '' },
    'prepayment',
    666_660,
    today,
  );
  assert.equal(plain(wrong.amount), 'El abono supera el capital que debes: $ 666.660');
  assert.equal(wrong.paymentDate, 'La fecha no puede ser futura.');
  assert.equal(wrong.paymentMethodId, 'Escoge el medio de pago.');
  assert.equal(adjustmentErrors({ ...abono, amount: NaN }, 'prepayment', 666_660, today).amount, 'Escribe el monto del abono.');
});

test('la rebaja pide motivo y no pide medio de pago', () => {
  const draft = { ...abono, paymentMethodId: '', reason: '  ' };
  const errors = adjustmentErrors(draft, 'discount', 666_660, today);
  assert.equal(errors.reason, 'Escribe el motivo de la rebaja.');
  assert.equal(errors.paymentMethodId, null);
  assert.equal(plain(adjustmentErrors({ ...draft, amount: 700_000 }, 'discount', 666_660, today).amount), 'La rebaja supera el capital que debes: $ 666.660');
});

test('arma la petición del abono y de la rebaja, con el plan solo si lo hay', () => {
  const plan = { frequency: 'DAILY' as const, installments: 22, installmentAmount: 20_000, firstDate: '2026-12-22', monthlyRate: null };
  assert.deepEqual(adjustmentRequest({ ...abono, notes: ' prima ' }, 'prepayment', plan), {
    amount: 300_000,
    paymentDate: today,
    paymentMethodId: 'nequi',
    notes: 'prima',
    plan,
  });
  assert.deepEqual(adjustmentRequest({ ...abono, reason: ' Pagó puntual ' }, 'discount', null), {
    amount: 300_000,
    discountDate: today,
    reason: 'Pagó puntual',
  });
});
