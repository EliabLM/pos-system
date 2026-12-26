import assert from 'node:assert/strict';
import { test } from 'node:test';
import { numericFormatter, removeNumericFormat, type NumericFormatProps } from 'react-number-format';
import { moneyInputProps } from '@/lib/money-input';
import {
  emptyPlanDraft,
  installmentProposal,
  liveFinalDateError,
  nextInstallmentProposal,
  planDescription,
  planDraftErrors,
  loanHeadline,
  planHeadline,
  planPreview,
  planRequest,
  planSummaryText,
  RATE_INPUT_PROPS,
  rateHint,
  withFrequency,
  withKind,
  withMonthlyRate,
  withLoanDate,
  withSuggestedInstallment,
  type PlanDraft,
} from './loan-plan-draft';

const plain = (text: string) => text.replace(/\s/g, ' ');

const daily: PlanDraft = {
  enabled: true,
  kind: 'EQUAL',
  finalDate: '',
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
    kind: 'EQUAL',
    finalDate: '',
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
    finalDate: null,
    monthlyRate: null,
  });
  assert.deepEqual(planDraftErrors({ ...daily, enabled: false, installments: NaN }, 1_000_000, '2026-12-01'), {
    installments: null,
    installmentAmount: null,
    firstDate: null,
    finalDate: null,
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

test('tras un abono, Pagar cuota reparte con el capital del plan nuevo y solo sus pagos', () => {
  const loan = {
    principal: 1_000_000,
    outstanding: 366_660,
    interestPaid: 66_660,
    plan: { ...daily, installments: 22, total: 440_000, firstDate: '2026-12-22', monthlyRate: null, paid: 0, capital: 366_660, interestPaid: 0 },
  };
  assert.equal(nextInstallmentProposal(loan, '2026-12-24'), 20_000);
  assert.deepEqual(
    [installmentProposal(loan, 20_000, '2026-12-24').capital, installmentProposal(loan, 20_000, '2026-12-24').interest],
    [16_666, 3_334],
  );
});

test('si cambia la fecha del préstamo, la primera fecha propuesta la sigue; la escrita a mano se queda', () => {
  const proposed = emptyPlanDraft('2026-12-26');
  assert.equal(withLoanDate(proposed, '2026-12-26', '2026-12-01').firstDate, '2027-01-01');
  assert.equal(withLoanDate({ ...proposed, firstDate: '2027-02-15' }, '2026-12-26', '2026-12-01').firstDate, '2027-02-15');
});

test('sin tasa, $1.000.000 en 3 cuotas de $333.333 se puede guardar: la última es $333.334 y no hay intereses', () => {
  const draft: PlanDraft = { ...daily, installments: 3, installmentAmount: 333_333, monthlyRate: NaN };
  assert.deepEqual(planDraftErrors(draft, 1_000_000, '2026-12-01'), {
    installments: null,
    installmentAmount: null,
    firstDate: null,
    finalDate: null,
    monthlyRate: null,
  });
  assert.equal(planPreview(draft, 1_000_000)?.interest, 0);
  assert.equal(planPreview(draft, 1_000_000)?.lastInstallment, 333_334);
  assert.equal(planRequest(draft)?.total, undefined);
  assert.equal(planPreview({ ...draft, installmentAmount: 333_334 }, 1_000_000)?.total, 1_000_000);
});

test('con tasa, el total es capital más intereses: $1.000.000 en 12 mensuales al 2 % devuelven $1.240.000', () => {
  const draft = withSuggestedInstallment(
    { ...daily, frequency: 'MONTHLY', installments: 12, monthlyRate: 2, installmentAmount: NaN },
    1_000_000,
  );
  assert.equal(draft.installmentAmount, 103_333);
  assert.deepEqual(
    [planPreview(draft, 1_000_000)?.total, planPreview(draft, 1_000_000)?.interest],
    [1_240_000, 240_000],
  );
});

const typed = (props: NumericFormatProps, keys: string): string => {
  let shown = '';
  for (const key of keys) {
    const caret = shown === '' ? 0 : shown.length - (props.suffix?.length ?? 0);
    const value = shown.slice(0, caret) + key + shown.slice(caret);
    const raw = removeNumericFormat(
      value,
      { from: { start: caret, end: caret }, to: { start: caret, end: caret + 1 }, lastValue: shown },
      props,
    );
    shown = numericFormatter(raw, props);
  }
  const end = shown.length;
  return removeNumericFormat(shown, { from: { start: 0, end }, to: { start: 0, end }, lastValue: shown }, props).replace(',', '.');
};

test('la tasa acepta coma o punto: 2,5 y 2.5 son 2,5 %, no 25 %', () => {
  assert.equal(typed(RATE_INPUT_PROPS, '2,5'), '2.5');
  assert.equal(typed(RATE_INPUT_PROPS, '2.5'), '2.5');
  assert.equal(typed({ ...moneyInputProps, suffix: ' %' }, '2.5'), '25');
  const allowed = RATE_INPUT_PROPS.isAllowed;
  assert.equal(allowed?.({ floatValue: 100, formattedValue: '100', value: '100' }), true);
  assert.equal(allowed?.({ floatValue: 100.5, formattedValue: '100,5', value: '100.5' }), false);
});

test('cambiar la tasa no pisa la cuota escrita a mano, y la ayuda lo dice', () => {
  const manual: PlanDraft = { ...daily, installmentAmount: 21_000, amountTouched: true };
  assert.equal(withMonthlyRate(manual, 12, 1_000_000).installmentAmount, 21_000);
  assert.equal(withMonthlyRate({ ...daily, installmentAmount: NaN }, 12, 1_000_000).installmentAmount, 20_667);
  assert.equal(
    plain(rateHint(manual, 1_000_000) ?? ''),
    'La escribiste a mano. Con la tasa sería $ 20.000.',
  );
  assert.match(plain(rateHint(daily, 1_000_000) ?? ''), /^Calculada:/);
});

test('Pagar cuota en la última cuota propone todo el capital pendiente más sus intereses', () => {
  const bank = { frequency: 'MONTHLY' as const, installments: 12, installmentAmount: 1_000_000, total: 12_000_000, firstDate: '2027-01-01', monthlyRate: null };
  const loan = { principal: 10_000_000, outstanding: 2_300_000, plan: { ...bank, paid: 11_000_000 } };
  assert.equal(nextInstallmentProposal(loan, '2027-12-01'), 2_466_663);
  assert.deepEqual(
    [installmentProposal(loan, 2_466_663, '2027-12-01').capital, installmentProposal(loan, 2_466_663, '2027-12-01').interest],
    [2_300_000, 166_663],
  );
});

test('si la última cuota es distinta, el resumen la dice', () => {
  const draft: PlanDraft = { ...daily, frequency: 'MONTHLY', installments: 3, installmentAmount: 333_333, monthlyRate: NaN, firstDate: '2027-01-01' };
  assert.match(plain(planSummaryText(draft, 1_000_000) ?? ''), /La última, \$ 333\.334\.$/);
  assert.doesNotMatch(plain(planSummaryText(daily, 1_000_000) ?? ''), /La última/);
});

const interestOnly: PlanDraft = {
  enabled: true,
  kind: 'INTEREST_ONLY',
  frequency: 'MONTHLY',
  installments: NaN,
  monthlyRate: NaN,
  installmentAmount: 300_000,
  firstDate: '2027-01-05',
  finalDate: '2027-06-05',
  amountTouched: true,
};

test('solo intereses: antes de guardar dice cuánto devuelves y la última con el capital (ejemplo C)', () => {
  assert.equal(planPreview(interestOnly, 10_000_000)?.total, 11_800_000);
  assert.equal(
    plain(planSummaryText(interestOnly, 10_000_000) ?? ''),
    '$ 1.800.000 de intereses en 6 cuotas de $ 300.000. La última, el 5 jun 2027, es de $ 10.300.000 con el capital.',
  );
});

test('solo intereses: la tasa propone los intereses y la ayuda lo explica', () => {
  const draft = withMonthlyRate({ ...interestOnly, installmentAmount: NaN, amountTouched: false }, 3, 10_000_000);
  assert.equal(draft.installmentAmount, 300_000);
  assert.equal(
    plain(rateHint(draft, 10_000_000) ?? ''),
    'Calculada: $ 10.000.000 × 3 % × 30 días / 30. Puedes cambiarla.',
  );
});

test('solo intereses: cambiar de tipo limpia el valor y deja que la tasa lo proponga', () => {
  const equal = { ...daily, frequency: 'MONTHLY' as const, monthlyRate: 3, installmentAmount: 20_000, amountTouched: true };
  const changed = withKind(equal, 'INTEREST_ONLY', 10_000_000);
  assert.equal(changed.kind, 'INTEREST_ONLY');
  assert.equal(changed.installmentAmount, 300_000);
  assert.equal(withKind(changed, 'INTEREST_ONLY', 10_000_000), changed);
});

test('solo intereses: pide los intereses, la primera fecha y la fecha final, sin pedir el número de cuotas', () => {
  const errors = planDraftErrors({ ...interestOnly, installmentAmount: NaN, finalDate: '' }, 10_000_000, '2026-12-01');
  assert.deepEqual(errors, {
    installments: null,
    installmentAmount: 'Escribe los intereses por cuota.',
    firstDate: null,
    finalDate: 'Escoge la fecha final.',
    monthlyRate: null,
  });
});

test('solo intereses: marca la fecha final antes de la primera y más de 400 cuotas en la fecha final', () => {
  assert.equal(
    planDraftErrors({ ...interestOnly, finalDate: '2027-01-04' }, 10_000_000, '2026-12-01').finalDate,
    'La fecha final no puede ser antes de la primera cuota.',
  );
  assert.equal(
    planDraftErrors({ ...interestOnly, frequency: 'DAILY', finalDate: '2028-06-01' }, 10_000_000, '2026-12-01').finalDate,
    'El número de cuotas va de 1 a 400.',
  );
});

test('solo intereses: la petición lleva el tipo y la fecha final, sin número de cuotas ni total', () => {
  assert.deepEqual(planRequest(interestOnly), {
    kind: 'INTEREST_ONLY',
    frequency: 'MONTHLY',
    installmentAmount: 300_000,
    firstDate: '2027-01-05',
    finalDate: '2027-06-05',
    monthlyRate: null,
  });
});

test('solo intereses: Pagar cuota propone todo como intereses hasta la última, que suma el capital', () => {
  const plan = { ...interestOnly, total: 11_800_000, installments: 6, lastDate: '2027-06-05', paid: 0 };
  const loan = { principal: 10_000_000, outstanding: 10_000_000, plan };
  assert.equal(nextInstallmentProposal(loan, '2027-01-05'), 300_000);
  assert.deepEqual(installmentProposal(loan, 300_000, '2027-01-05'), {
    capital: 0,
    interest: 300_000,
    covers: [{ number: 1, dueDate: '2027-01-05', covered: 300_000, pending: 0, status: 'UPCOMING' }],
  });
  const last = { ...loan, plan: { ...plan, paid: 1_500_000 } };
  assert.equal(nextInstallmentProposal(last, '2027-06-05'), 10_300_000);
  assert.equal(installmentProposal(last, 10_300_000, '2027-06-05').capital, 10_000_000);
});

test('solo intereses: el encabezado y la descripción del detalle', () => {
  const plan = { ...interestOnly, total: 11_800_000, installments: 6, lastDate: '2027-06-05' };
  assert.equal(plain(planHeadline(10_000_000, plan)), 'Solo intereses · $ 10.000.000 · $ 300.000 cada mes');
  assert.equal(
    plain(planDescription(plan)),
    'Intereses el 5 de cada mes. El capital completo se paga el 5 jun 2027, con la última.',
  );
});

test('el encabezado usa el capital sobre el que se armó el plan, no lo prestado', () => {
  const plan = { ...interestOnly, installmentAmount: 240_000, total: 9_440_000, installments: 6, lastDate: '2027-06-05', capital: 8_000_000 };
  assert.equal(plain(loanHeadline({ principal: 10_000_000, plan })), 'Solo intereses · $ 8.000.000 · $ 240.000 cada mes');
});

test('solo intereses: con la fecha final antes de la primera no hay resumen y el error se ve al escribirla', () => {
  const draft: PlanDraft = { ...interestOnly, finalDate: '2027-01-04' };
  assert.equal(planPreview(draft, 10_000_000), null);
  assert.equal(planSummaryText(draft, 10_000_000), null);
  const errors = planDraftErrors(draft, 10_000_000, '2026-12-01');
  assert.equal(liveFinalDateError(draft, errors), 'La fecha final no puede ser antes de la primera cuota.');
  assert.equal(liveFinalDateError({ ...draft, finalDate: '' }, planDraftErrors({ ...draft, finalDate: '' }, 10_000_000, '2026-12-01')), null);
});

test('solo intereses: Pagar cuota no cuenta el capital abonado como intereses', () => {
  const plan = { ...interestOnly, total: 11_800_000, installments: 6, lastDate: '2027-06-05', paid: 5_000_000 };
  const loan = { principal: 10_000_000, outstanding: 5_000_000, interestPaid: 0, plan };
  assert.equal(nextInstallmentProposal(loan, '2027-03-06'), 300_000);
  assert.deepEqual(
    [installmentProposal(loan, 300_000, '2027-03-06').capital, installmentProposal(loan, 300_000, '2027-03-06').interest],
    [0, 300_000],
  );
});
