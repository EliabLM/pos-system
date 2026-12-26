import { describe, expect, it } from 'vitest';
import { dueNoticeOf, isDueNoticeHour, isFirstMorningAfter, type DueNoticeDebt } from '@pos/core/due-notice';
import { loansDue, type DueLoan } from '@pos/core/loan-due';
import { interestOnlyPlan, loanInstallments, type LoanPlan } from '@pos/core/loan-plan';
import { accountsPayableOf } from '@pos/core/payable-figures';
import { purchasePayable, type PayablePurchase } from '@pos/core/purchase-payable';

const day = (value: string) => new Date(`${value}T00:00:00.000Z`);
const at7 = (value: string) => new Date(`${value}T07:00:00.000-05:00`);

type Plan = { frequency: 'ONCE' | 'WEEKLY'; installment: number | null; firstDate: string } | null;

interface DebtInput {
  supplier: { id: string; name: string };
  number: string;
  total: number;
  plan: Plan;
  payments?: { amount: number; paymentDate: string }[];
  kind?: 'PURCHASE' | 'OPENING_BALANCE';
}

const debtsAt = (inputs: DebtInput[], now: Date): DueNoticeDebt[] =>
  inputs.map((input) => {
    const purchase: PayablePurchase = {
      status: 'RECEIVED',
      total: input.total,
      paymentsTracked: true,
      payments: (input.payments ?? []).map((payment) => ({ amount: payment.amount, paymentDate: day(payment.paymentDate) })),
      discounts: [],
      planFrequency: input.plan?.frequency ?? null,
      planInstallment: input.plan?.installment ?? null,
      planFirstDate: input.plan ? day(input.plan.firstDate) : null,
    };
    return {
      supplier: { id: input.supplier.id, name: input.supplier.name, taxId: null, isActive: true },
      purchaseNumber: input.number,
      kind: input.kind ?? 'PURCHASE',
      payable: purchasePayable(purchase, now),
    };
  });

const sabana = { id: 's1', name: 'Distribuidora La Sabana' };
const pradera = { id: 's2', name: 'Lácteos Pradera Verde' };

const reference: DebtInput = {
  supplier: sabana,
  number: 'COMP-0001',
  total: 1_200_000,
  plan: { frequency: 'WEEKLY', installment: 600_000, firstDate: '2027-01-04' },
};

const days = (from: string, count: number) =>
  Array.from({ length: count }, (_, index) => new Date(Date.parse(`${from}T00:00:00.000Z`) + index * 86_400_000).toISOString().slice(0, 10));

describe('ejemplo de referencia de #808', () => {
  const noticeOn = (value: string) => dueNoticeOf(debtsAt([reference], at7(value)), at7(value));

  it('sale exactamente los días de la tabla', () => {
    const sent = days('2026-12-28', 22).filter((value) => noticeOn(value) !== null);
    expect(sent).toEqual(['2027-01-01', '2027-01-04', '2027-01-05', '2027-01-08', '2027-01-11', '2027-01-12', '2027-01-18']);
  });

  it('el viernes 1 avisa la primera cuota, que vence en 3 días', () => {
    expect(noticeOn('2027-01-01')).toEqual({
      day: '2027-01-01',
      reasons: ['DUE_SOON'],
      installments: 1,
      overdue: { total: 0, count: 0, items: [], more: 0 },
      upcoming: {
        from: '2027-01-01',
        to: '2027-01-08',
        total: 600_000,
        count: 1,
        items: [{ supplierName: 'Distribuidora La Sabana', purchaseNumber: 'COMP-0001', kind: 'PURCHASE', dueDate: '2027-01-04', pending: 600_000 }],
        more: 0,
      },
    });
  });

  it('el lunes 4 avisa que vence hoy', () => {
    const notice = noticeOn('2027-01-04');
    expect(notice?.reasons).toEqual(['DUE_TODAY']);
    expect(notice?.upcoming.total).toBe(1_200_000);
    expect(notice?.upcoming.items.map((item) => item.dueDate)).toEqual(['2027-01-04', '2027-01-11']);
    expect(notice?.overdue.total).toBe(0);
  });

  it('el martes 5 avisa $600.000 vencidos', () => {
    const notice = noticeOn('2027-01-05');
    expect(notice?.reasons).toEqual(['DUE_YESTERDAY']);
    expect(notice?.overdue).toEqual({
      total: 600_000,
      count: 1,
      items: [{ supplierName: 'Distribuidora La Sabana', purchaseNumber: 'COMP-0001', kind: 'PURCHASE', dueDate: '2027-01-04', pending: 600_000 }],
      more: 0,
    });
    expect(notice?.upcoming.total).toBe(600_000);
  });

  it('el viernes 8 trae las dos cuotas', () => {
    const notice = noticeOn('2027-01-08');
    expect(notice?.reasons).toEqual(['DUE_SOON']);
    expect(notice?.installments).toBe(2);
    expect(notice?.overdue.total).toBe(600_000);
    expect(notice?.upcoming.items.map((item) => item.dueDate)).toEqual(['2027-01-11']);
  });

  it('el lunes 11 sale uno solo aunque vence la segunda y hay algo vencido', () => {
    expect(noticeOn('2027-01-11')?.reasons).toEqual(['DUE_TODAY', 'MONDAY_OVERDUE']);
  });

  it('el martes 12 avisa $1.200.000 vencidos', () => {
    const notice = noticeOn('2027-01-12');
    expect(notice?.overdue.total).toBe(1_200_000);
    expect(notice?.overdue.items.map((item) => item.dueDate)).toEqual(['2027-01-04', '2027-01-11']);
  });

  it('el lunes 18 recuerda lo que sigue vencido', () => {
    const notice = noticeOn('2027-01-18');
    expect(notice?.reasons).toEqual(['MONDAY_OVERDUE']);
    expect(notice?.overdue.total).toBe(1_200_000);
  });
});

describe('qué cuenta para el aviso', () => {
  it('una compra sin plan no genera aviso aunque tenga saldo', () => {
    const now = at7('2027-01-11');
    expect(dueNoticeOf(debtsAt([{ supplier: sabana, number: 'COMP-0002', total: 900_000, plan: null }], now), now)).toBeNull();
  });

  it('una cuota pagada antes de las 7:00 no aparece ni dispara el aviso', () => {
    const now = at7('2027-01-04');
    const paid = { ...reference, payments: [{ amount: 600_000, paymentDate: '2027-01-04' }] };
    expect(dueNoticeOf(debtsAt([paid], now), now)).toBeNull();
  });

  it('el total vencido y el de los próximos 7 días son los del resumen de Cuentas por pagar', () => {
    const now = at7('2027-01-11');
    const debts = debtsAt(
      [
        reference,
        { supplier: pradera, number: 'SALDO-0001', kind: 'OPENING_BALANCE', total: 450_500.5, plan: { frequency: 'ONCE', installment: null, firstDate: '2027-01-15' } },
        { supplier: pradera, number: 'COMP-0003', total: 300_000, payments: [{ amount: 50_000, paymentDate: '2027-01-02' }], plan: { frequency: 'WEEKLY', installment: 100_000, firstDate: '2026-12-28' } },
      ],
      now,
    );
    const { summary } = accountsPayableOf(debts, now);
    const notice = dueNoticeOf(debts, now);
    expect(notice?.overdue.total).toBe(summary.overdue);
    expect(notice?.upcoming.total).toBe(summary.upcoming.amount);
    expect(notice?.upcoming.count).toBe(summary.upcoming.count);
    expect(notice?.overdue.total).toBe(750_000);
    expect(notice?.upcoming.total).toBe(1_150_500.5);
  });

  it('cada bloque trae hasta 10 cuotas, la más vieja primero, y cuenta las demás', () => {
    const now = at7('2027-01-18');
    const debts = debtsAt(
      [
        { supplier: pradera, number: 'COMP-0010', total: 1_200_000, plan: { frequency: 'WEEKLY', installment: 100_000, firstDate: '2026-10-26' } },
        { supplier: sabana, number: 'COMP-0011', total: 50_000, plan: { frequency: 'ONCE', installment: null, firstDate: '2026-10-26' } },
      ],
      now,
    );
    const notice = dueNoticeOf(debts, now);
    expect(notice?.overdue.count).toBe(13);
    expect(notice?.overdue.total).toBe(1_250_000);
    expect(notice?.overdue.more).toBe(3);
    expect(notice?.overdue.items).toHaveLength(10);
    expect(notice?.overdue.items.slice(0, 3).map((item) => [item.dueDate, item.purchaseNumber])).toEqual([
      ['2026-10-26', 'COMP-0011'],
      ['2026-10-26', 'COMP-0010'],
      ['2026-11-02', 'COMP-0010'],
    ]);
    expect(notice?.installments).toBe(13);
  });
});

describe('la primera mañana después de confirmar el correo', () => {
  const firstMorning = (value: string, inputs: DebtInput[]) =>
    dueNoticeOf(debtsAt(inputs, at7(value)), at7(value), { firstMorning: true });

  it('sale con lo vencido y lo próximo aunque ninguna regla de siempre toque', () => {
    expect(dueNoticeOf(debtsAt([reference], at7('2027-01-06')), at7('2027-01-06'))).toBeNull();
    const notice = firstMorning('2027-01-06', [reference]);
    expect(notice?.reasons).toEqual(['FIRST_MORNING']);
    expect(notice?.overdue.total).toBe(600_000);
    expect(notice?.upcoming.total).toBe(600_000);
    expect(notice?.installments).toBe(2);
  });

  it('sale con solo lo de los próximos 7 días', () => {
    const notice = firstMorning('2026-12-29', [reference]);
    expect(notice?.reasons).toEqual(['FIRST_MORNING']);
    expect(notice?.overdue.count).toBe(0);
    expect(notice?.upcoming.total).toBe(600_000);
  });

  it('no sale si no hay nada vencido ni de los próximos 7 días', () => {
    expect(firstMorning('2026-12-20', [reference])).toBeNull();
    expect(firstMorning('2027-01-06', [{ ...reference, plan: null }])).toBeNull();
  });

  it('se suma a las razones de siempre sin repetir el aviso', () => {
    expect(firstMorning('2027-01-04', [reference])?.reasons).toEqual(['DUE_TODAY', 'FIRST_MORNING']);
  });

  it('es el día de Colombia siguiente al de la confirmación', () => {
    const confirmed = new Date('2027-01-05T23:30:00.000-05:00');
    expect(isFirstMorningAfter(confirmed, at7('2027-01-05'))).toBe(false);
    expect(isFirstMorningAfter(confirmed, at7('2027-01-06'))).toBe(true);
    expect(isFirstMorningAfter(confirmed, at7('2027-01-07'))).toBe(false);
    expect(isFirstMorningAfter(new Date('2027-01-06T00:30:00.000-05:00'), at7('2027-01-06'))).toBe(false);
    expect(isFirstMorningAfter(null, at7('2027-01-06'))).toBe(false);
  });
});

describe('hora del aviso', () => {
  it('corre de las 7:00 a. m. a las 12:00 m. de Colombia, todos los días', () => {
    expect(isDueNoticeHour(new Date('2027-01-03T06:59:59.000-05:00'))).toBe(false);
    expect(isDueNoticeHour(new Date('2027-01-03T07:00:00.000-05:00'))).toBe(true);
    expect(isDueNoticeHour(new Date('2027-01-03T11:59:59.000-05:00'))).toBe(true);
    expect(isDueNoticeHour(new Date('2027-01-03T12:00:00.000-05:00'))).toBe(false);
  });
});

const dailyPlan = (firstDate: string): LoanPlan => ({
  frequency: 'DAILY',
  installments: 60,
  installmentAmount: 20_000,
  total: 1_200_000,
  firstDate,
  monthlyRate: 10,
});

const bankPlan: LoanPlan = {
  frequency: 'MONTHLY',
  installments: 12,
  installmentAmount: 1_000_000,
  total: 12_000_000,
  firstDate: '2027-01-15',
  monthlyRate: null,
};

const weeklyPlan: LoanPlan = {
  frequency: 'WEEKLY',
  installments: 4,
  installmentAmount: 250_000,
  total: 1_000_000,
  firstDate: '2027-01-08',
  monthlyRate: null,
};

const loanAt = (id: string, lender: string, plan: LoanPlan, principal: number, paid: number, now: Date): DueLoan => ({
  id,
  lender,
  frequency: plan.frequency,
  installments: loanInstallments(plan, principal, { paid, status: 'OPEN' }, new Date(now.getTime() - 5 * 3_600_000).toISOString().slice(0, 10)),
});

describe('cuotas de préstamos en el aviso', () => {
  const efrain = (value: string, firstDate: string, paid: number) =>
    loanAt('l1', 'Don Efraín Rojas', dailyPlan(firstDate), 1_000_000, paid, at7(value));
  const noticeOf = (value: string, loans: DueLoan[], debts: DueNoticeDebt[] = []) =>
    dueNoticeOf(debts, at7(value), { loans });

  it('un préstamo diario al día no genera correo', () => {
    expect(noticeOf('2027-01-06', [efrain('2027-01-06', '2027-01-01', 100_000)])).toBeNull();
  });

  it('un préstamo diario con la de hoy sin pagar tampoco', () => {
    expect(noticeOf('2027-01-04', [efrain('2027-01-04', '2027-01-04', 0)])).toBeNull();
  });

  it('un préstamo diario recién atrasado avisa porque ayer venció la cuota sin cubrir más vieja', () => {
    const notice = noticeOf('2027-01-06', [efrain('2027-01-06', '2027-01-01', 80_000)]);
    expect(notice?.reasons).toEqual(['DUE_YESTERDAY']);
    expect(notice?.installments).toBe(9);
    expect(notice?.overdue.count).toBe(0);
    expect(notice?.loans?.overdue).toEqual({
      amount: 20_000,
      count: 1,
      lines: [
        {
          loanId: 'l1',
          lender: 'Don Efraín Rojas',
          frequency: 'DAILY',
          count: 1,
          amount: 20_000,
          installmentAmount: 20_000,
          firstDate: '2027-01-05',
          lastDate: '2027-01-05',
        },
      ],
    });
    expect(notice?.loans?.upcoming).toMatchObject({ from: '2027-01-06', to: '2027-01-13', amount: 160_000, count: 8 });
    expect(notice?.loans?.upcoming.lines).toHaveLength(1);
  });

  it('un préstamo diario atrasado varios días no avisa entre semana', () => {
    expect(noticeOf('2027-01-06', [efrain('2027-01-06', '2027-01-01', 60_000)])).toBeNull();
    expect(noticeOf('2027-01-07', [efrain('2027-01-07', '2027-01-01', 60_000)])).toBeNull();
  });

  it('un préstamo diario atrasado varios días avisa el lunes con todo lo vencido', () => {
    const notice = noticeOf('2027-01-11', [efrain('2027-01-11', '2027-01-01', 60_000)]);
    expect(notice?.reasons).toEqual(['MONDAY_OVERDUE']);
    expect(notice?.loans?.overdue).toMatchObject({ amount: 140_000, count: 7 });
    expect(notice?.loans?.overdue.lines[0]).toMatchObject({ count: 7, firstDate: '2027-01-04', lastDate: '2027-01-10' });
    expect(notice?.loans?.upcoming).toMatchObject({ amount: 160_000, count: 8 });
  });

  it('el lunes un préstamo diario al día no avisa', () => {
    expect(noticeOf('2027-01-11', [efrain('2027-01-11', '2027-01-01', 200_000)])).toBeNull();
  });

  it('una cuota mensual avisa 3 días antes, el mismo día y al día siguiente', () => {
    const bank = (value: string) => noticeOf(value, [loanAt('b', 'Banco del Valle', bankPlan, 10_000_000, 0, at7(value))]);
    expect(bank('2027-01-11')).toBeNull();
    expect(bank('2027-01-12')?.reasons).toEqual(['DUE_SOON']);
    expect(bank('2027-01-12')?.loans?.upcoming).toMatchObject({ amount: 1_000_000, count: 1 });
    expect(bank('2027-01-13')).toBeNull();
    expect(bank('2027-01-15')?.reasons).toEqual(['DUE_TODAY']);
    expect(bank('2027-01-16')?.reasons).toEqual(['DUE_YESTERDAY']);
    expect(bank('2027-01-17')).toBeNull();
    expect(bank('2027-01-18')?.reasons).toEqual(['MONDAY_OVERDUE']);
    expect(bank('2027-01-18')?.loans?.overdue).toMatchObject({ amount: 1_000_000, count: 1 });
  });

  it('una cuota semanal sigue las mismas reglas', () => {
    const weekly = (value: string) => noticeOf(value, [loanAt('w', 'Doña Marta', weeklyPlan, 1_000_000, 0, at7(value))]);
    expect(weekly('2027-01-05')?.reasons).toEqual(['DUE_SOON']);
    expect(weekly('2027-01-08')?.reasons).toEqual(['DUE_TODAY']);
    expect(weekly('2027-01-09')?.reasons).toEqual(['DUE_YESTERDAY']);
  });

  it('si el correo sale por otra razón trae también las cuotas diarias en una línea', () => {
    const now = at7('2027-01-04');
    const debts = debtsAt([reference], now);
    const notice = noticeOf('2027-01-04', [efrain('2027-01-04', '2027-01-04', 0)], debts);
    expect(notice?.reasons).toEqual(['DUE_TODAY']);
    expect(notice?.installments).toBe(2 + 8);
    expect(notice?.loans?.upcoming.count).toBe(8);
    expect(notice?.loans?.upcoming.lines).toEqual([
      {
        loanId: 'l1',
        lender: 'Don Efraín Rojas',
        frequency: 'DAILY',
        count: 8,
        amount: 160_000,
        installmentAmount: 20_000,
        firstDate: '2027-01-04',
        lastDate: '2027-01-11',
      },
    ]);
    expect(notice?.upcoming.total).toBe(1_200_000);
  });

  it('las cifras de préstamos son las de loansDue, la fuente del Panel', () => {
    const loans = [efrain('2027-01-11', '2027-01-01', 60_000), loanAt('b', 'Banco del Valle', bankPlan, 10_000_000, 0, at7('2027-01-11'))];
    const notice = noticeOf('2027-01-11', loans);
    expect(notice?.loans).toEqual(loansDue(loans, at7('2027-01-11')));
  });

  it('con proveedores y préstamos el aviso es uno solo y cuenta las cuotas de los dos', () => {
    const now = at7('2027-01-11');
    const notice = noticeOf('2027-01-11', [efrain('2027-01-11', '2027-01-01', 60_000)], debtsAt([reference], now));
    expect(notice?.reasons).toEqual(['DUE_TODAY', 'MONDAY_OVERDUE']);
    expect(notice?.overdue.count).toBe(1);
    expect(notice?.loans?.overdue.count).toBe(7);
    expect(notice?.installments).toBe(1 + 1 + 7 + 8);
  });

  it('una cuota quincenal avisa 3 días antes, el día y el día siguiente', () => {
    const plan: LoanPlan = { frequency: 'BIWEEKLY', installments: 6, installmentAmount: 500_000, total: 3_000_000, firstDate: '2027-01-15', monthlyRate: null };
    const biweekly = (value: string) => noticeOf(value, [loanAt('q', 'Cooperativa', plan, 2_500_000, 0, at7(value))]);
    expect(biweekly('2027-01-11')).toBeNull();
    expect(biweekly('2027-01-12')?.reasons).toEqual(['DUE_SOON']);
    expect(biweekly('2027-01-15')?.reasons).toEqual(['DUE_TODAY']);
    expect(biweekly('2027-01-16')?.reasons).toEqual(['DUE_YESTERDAY']);
    expect(biweekly('2027-01-17')).toBeNull();
    expect(biweekly('2027-01-25')?.reasons).toEqual(['MONDAY_OVERDUE']);
    expect(biweekly('2027-01-27')?.reasons).toEqual(['DUE_SOON']);
  });

  it('un plan de solo intereses avisa por cada fecha de intereses y la última trae el capital', () => {
    const plan = interestOnlyPlan({ frequency: 'MONTHLY', installmentAmount: 300_000, firstDate: '2027-01-15', finalDate: '2027-03-15', monthlyRate: null }, 10_000_000);
    const only = (value: string) => noticeOf(value, [loanAt('i', 'Banco del Valle', plan, 10_000_000, 0, at7(value))]);
    expect(only('2027-01-12')?.reasons).toEqual(['DUE_SOON']);
    expect(only('2027-01-12')?.loans?.upcoming).toMatchObject({ amount: 300_000, count: 1 });
    expect(only('2027-01-16')?.reasons).toEqual(['DUE_YESTERDAY']);
    expect(only('2027-01-18')?.reasons).toEqual(['MONDAY_OVERDUE']);
    expect(only('2027-03-12')?.loans?.upcoming).toMatchObject({ amount: 10_300_000, count: 1 });
    expect(only('2027-01-20')).toBeNull();
  });

  it('un préstamo sin cuotas pendientes no genera aviso', () => {
    expect(noticeOf('2027-01-12', [{ id: 'n', lender: 'Familiar', frequency: 'MONTHLY', installments: [] }])).toBeNull();
  });

  it('la primera mañana sale también con solo cuotas de préstamos', () => {
    const notice = dueNoticeOf([], at7('2027-01-06'), { firstMorning: true, loans: [efrain('2027-01-06', '2027-01-01', 100_000)] });
    expect(notice?.reasons).toEqual(['FIRST_MORNING']);
    expect(notice?.loans?.upcoming.count).toBe(8);
  });

  it('sin préstamos el aviso no trae el bloque', () => {
    expect(dueNoticeOf(debtsAt([reference], at7('2027-01-04')), at7('2027-01-04'))).not.toHaveProperty('loans');
    expect(dueNoticeOf(debtsAt([reference], at7('2027-01-04')), at7('2027-01-04'), { loans: [] })).not.toHaveProperty('loans');
  });
});
