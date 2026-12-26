import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  deductedText,
  emptyLoanDraft,
  loanChanges,
  loanDraftErrors,
  loanDraftOf,
  loanRequest,
  loanSubtitle,
  moveActiveOption,
  nextInstallmentText,
  openCountText,
  openLoanEdit,
  type LoanDraft,
} from './loan-format';

const plain = (text: string) => text.replace(/\s/g, ' ');
const today = '2026-12-24';

const bank: LoanDraft = {
  ...emptyLoanDraft(today),
  lender: 'Financiera Monteverde',
  principal: 10_000_000,
  loanDate: '2026-12-01',
  notes: 'Crédito de libre inversión',
  received: true,
  disbursedOn: '2026-12-01',
  paymentMethodId: 'transfer',
  lessDelivered: true,
  disbursedAmount: 9_800_000,
};

const loan = {
  id: 'loan-1',
  lender: 'Financiera Monteverde',
  principal: 10_000_000,
  loanDate: '2026-12-01',
  notes: 'Crédito de libre inversión',
  disbursement: {
    date: '2026-12-01',
    paymentMethod: { id: 'transfer', name: 'Transferencia', type: 'TRANSFER' as const },
    amount: 9_800_000,
    deducted: 200_000,
  },
  capitalPaid: 0,
  interestPaid: 0,
  discounted: 0,
  outstanding: 10_000_000,
  planCapital: 10_000_000,
  status: 'OPEN' as const,
  canDelete: true,
  plan: null,
  createdBy: { id: 'u', name: 'Dueña' },
  createdAt: '2026-12-01T15:00:00.000Z',
};

test('con $10.000.000 prestados y $9.800.000 entregados, dice que descontaron $200.000 y que se deben $10.000.000', () => {
  assert.equal(
    plain(deductedText(10_000_000, 9_800_000, '2026-12-01')),
    'Te descontaron $ 200.000. Cuentan como intereses y otros cobros del 1 dic. La entrada es de $ 9.800.000 y debes $ 10.000.000.',
  );
});

test('un préstamo con entrada manda fecha, medio y plata entregada', () => {
  assert.deepEqual(loanRequest(bank), {
    lender: 'Financiera Monteverde',
    principal: 10_000_000,
    loanDate: '2026-12-01',
    notes: 'Crédito de libre inversión',
    disbursement: { date: '2026-12-01', paymentMethodId: 'transfer', amount: 9_800_000 },
  });
});

test('si no entregaron menos, la plata entregada es el capital; sin entrada no manda medio ni plata', () => {
  assert.deepEqual(loanRequest({ ...bank, lessDelivered: false }).disbursement, {
    date: '2026-12-01',
    paymentMethodId: 'transfer',
    amount: 10_000_000,
  });
  assert.equal(loanRequest({ ...bank, received: false, notes: '  ' }).disbursement, null);
  assert.equal(loanRequest({ ...bank, received: false, notes: '  ' }).notes, null);
});

test('marca prestamista, capital, fechas futuras, medio y plata entregada mayor que el capital', () => {
  assert.deepEqual(loanDraftErrors(emptyLoanDraft(today), today), {
    lender: 'Escribe quién te prestó',
    principal: 'Escribe el capital',
    loanDate: null,
    disbursedOn: null,
    paymentMethodId: 'Escoge el medio de pago',
    disbursedAmount: null,
  });
  assert.equal(loanDraftErrors({ ...emptyLoanDraft(today), received: false }, today).paymentMethodId, null);
  assert.deepEqual(
    loanDraftErrors(
      { ...bank, loanDate: '2026-12-28', disbursedOn: '2026-12-29', paymentMethodId: '', disbursedAmount: 10_000_001 },
      today,
    ),
    {
      lender: null,
      principal: null,
      loanDate: 'No puede ser futura. Hoy es 24 dic 2026.',
      disbursedOn: 'No puede ser futura. Hoy es 24 dic 2026.',
      paymentMethodId: 'Escoge el medio de pago',
      disbursedAmount: 'No puede superar el capital',
    },
  );
  assert.equal(loanDraftErrors({ ...bank, disbursedOn: '2026-11-30' }, today).disbursedOn, 'No puede ser antes del préstamo');
});

test('al editar manda solo lo que cambió', () => {
  const draft = loanDraftOf(loan, today);

  assert.deepEqual(loanChanges(loan, draft), {});
  assert.deepEqual(loanChanges(loan, { ...draft, lender: 'Monteverde S.A.', notes: '' }), {
    lender: 'Monteverde S.A.',
    notes: null,
  });
  assert.deepEqual(loanChanges(loan, { ...draft, received: false }), { disbursement: null });
  assert.deepEqual(loanChanges(loan, { ...draft, disbursedAmount: 9_500_000 }), {
    disbursement: { date: '2026-12-01', paymentMethodId: 'transfer', amount: 9_500_000 },
  });
});

test('al guardar compara con el préstamo como estaba al abrir el formulario', () => {
  const edit = openLoanEdit(loan, today);
  loan.principal = 12_000_000;

  assert.equal(edit.draft.principal, 10_000_000);
  assert.deepEqual(edit.changes({ ...edit.draft, notes: 'Pagaré firmado' }), { notes: 'Pagaré firmado' });
  loan.principal = 10_000_000;
});

test('las flechas recorren las sugerencias en círculo, desde fuera de la lista', () => {
  assert.equal(moveActiveOption('ArrowDown', -1, 3), 0);
  assert.equal(moveActiveOption('ArrowDown', 1, 3), 2);
  assert.equal(moveActiveOption('ArrowDown', 2, 3), 0);
  assert.equal(moveActiveOption('ArrowUp', -1, 3), 2);
  assert.equal(moveActiveOption('ArrowUp', 0, 3), 2);
  assert.equal(moveActiveOption('ArrowDown', -1, 0), -1);
});

test('el subtítulo de la fila dice la nota y que no tiene plan, o cuándo se pagó', () => {
  assert.equal(loanSubtitle(loan), 'Crédito de libre inversión · sin plan');
  assert.equal(loanSubtitle({ ...loan, notes: null }), 'Sin plan de cuotas');
  assert.equal(loanSubtitle({ ...loan, status: 'PAID' }), 'Crédito de libre inversión · pagado');
});

test('los préstamos abiertos se cuentan en singular y plural', () => {
  assert.equal(openCountText(1), '1 préstamo abierto');
  assert.equal(openCountText(4), '4 préstamos abiertos');
});

test('con plan, la fila dice la cuota y la próxima por pagar, con Hoy si es de hoy', () => {
  const plan = { frequency: 'DAILY' as const, nextDue: { number: 23, dueDate: '2026-12-24', pending: 20_000 } };
  assert.equal(loanSubtitle({ notes: 'Para surtir diciembre', status: 'OPEN', plan }), 'Para surtir diciembre · cuota diaria');
  assert.equal(loanSubtitle({ notes: null, status: 'OPEN', plan }), 'Cuota diaria');
  assert.equal(nextInstallmentText({ status: 'OPEN', plan }, today)?.replace(/\s/g, ' '), 'Hoy · $ 20.000');
  const later = { ...plan, nextDue: { number: 24, dueDate: '2026-12-25', pending: 20_000 } };
  assert.equal(nextInstallmentText({ status: 'OPEN', plan: later }, today)?.replace(/\s/g, ' '), '25 dic · $ 20.000');
  assert.equal(nextInstallmentText({ status: 'OPEN', plan: { ...plan, nextDue: null } }, today), '—');
  assert.equal(nextInstallmentText({ status: 'OPEN', plan: null }, today), '—');
  assert.equal(nextInstallmentText({ status: 'PAID', plan }, today), '—');
});
