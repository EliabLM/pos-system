import { describe, expect, it } from 'vitest';
import { allocatePayment, installmentEffect, sameAllocation, type AllocatableDebt } from '@pos/core/payment-allocation';
import { purchasePayable, type PayablePurchase } from '@pos/core/purchase-payable';

const day = (value: string) => new Date(`${value}T00:00:00.000Z`);
const now = new Date('2026-12-24T15:00:00.000Z');

type Plan = { frequency: 'ONCE' | 'WEEKLY'; installment: number | null; firstDate: string } | null;

const purchaseOf = (
  total: number,
  payments: { amount: number; paymentDate: string }[] = [],
  plan: Plan = null,
): PayablePurchase => ({
    status: 'RECEIVED',
    total,
    paymentsTracked: true,
    payments: payments.map((payment) => ({ amount: payment.amount, paymentDate: day(payment.paymentDate) })),
    discounts: [],
    planFrequency: plan?.frequency ?? null,
    planInstallment: plan?.installment ?? null,
    planFirstDate: plan ? day(plan.firstDate) : null,
});

const debt = (
  id: string,
  date: string,
  total: number,
  payments: { amount: number; paymentDate: string }[] = [],
  plan: Plan = null,
): AllocatableDebt => ({ id, date, payable: purchasePayable(purchaseOf(total, payments, plan), now) });

describe('reparto de un pago entre lo que se le debe a un proveedor', () => {
  it('con $500.000 y $300.000, un pago de $600.000 deja la primera en 0 y la segunda en $200.000 si la primera vence antes', () => {
    const first = debt('a', '2026-12-01', 500_000, [], { frequency: 'ONCE', installment: null, firstDate: '2026-12-20' });
    const second = debt('b', '2026-11-01', 300_000, [], { frequency: 'ONCE', installment: null, firstDate: '2026-12-28' });

    expect(allocatePayment([second, first], 600_000)).toEqual([
      expect.objectContaining({ purchaseId: 'a', amount: 500_000, remaining: 0 }),
      expect.objectContaining({ purchaseId: 'b', amount: 100_000, remaining: 200_000 }),
    ]);
  });

  it('paga primero la cuota sin pagar más vieja aunque sea de otra compra, y salta de una compra a otra', () => {
    const weekly = debt('semanal', '2026-12-01', 1_200_000, [], { frequency: 'WEEKLY', installment: 600_000, firstDate: '2026-12-10' });
    const once = debt('unica', '2026-12-05', 400_000, [], { frequency: 'ONCE', installment: null, firstDate: '2026-12-15' });

    expect(allocatePayment([weekly, once], 1_100_000)).toEqual([
      { purchaseId: 'semanal', amount: 700_000, remaining: 500_000, plan: true },
      { purchaseId: 'unica', amount: 400_000, remaining: 0, plan: true },
    ]);
  });

  it('lo que no tiene plan va al final, de la más vieja a la más nueva, aunque sea anterior a las cuotas', () => {
    const planned = debt('plan', '2026-12-12', 3_400_000, [{ amount: 1_000_000, paymentDate: '2026-12-12' }], {
      frequency: 'WEEKLY',
      installment: 600_000,
      firstDate: '2026-12-19',
    });
    const newer = debt('nueva', '2026-12-10', 200_000);
    const opening = debt('saldo', '2026-11-30', 450_000);

    expect(allocatePayment([newer, planned, opening], 2_570_000)).toEqual([
      { purchaseId: 'plan', amount: 2_400_000, remaining: 0, plan: true },
      { purchaseId: 'saldo', amount: 170_000, remaining: 280_000, plan: false },
    ]);
  });

  it('deja fuera lo que no recibe nada', () => {
    const planned = debt('plan', '2026-12-12', 1_800_000, [{ amount: 600_000, paymentDate: '2026-12-19' }], {
      frequency: 'WEEKLY',
      installment: 600_000,
      firstDate: '2026-12-19',
    });
    const other = debt('otra', '2026-12-20', 90_000);

    expect(allocatePayment([planned, other], 700_000)).toEqual([
      { purchaseId: 'plan', amount: 700_000, remaining: 500_000, plan: true },
    ]);
  });

  it('con la misma fecha desempata por id, y respeta los centavos', () => {
    const b = debt('b', '2026-12-01', 100.5);
    const a = debt('a', '2026-12-01', 100.25);

    expect(allocatePayment([b, a], 150.75).map(({ purchaseId, amount, remaining }) => ({ purchaseId, amount, remaining }))).toEqual([
      { purchaseId: 'a', amount: 100.25, remaining: 0 },
      { purchaseId: 'b', amount: 50.5, remaining: 50 },
    ]);
  });

  it('compara dos repartos por compra y monto, en orden', () => {
    const lines = [
      { purchaseId: 'a', amount: 10 },
      { purchaseId: 'b', amount: 5 },
    ];

    expect(sameAllocation(lines, [{ purchaseId: 'a', amount: 10 }, { purchaseId: 'b', amount: 5 }])).toBe(true);
    expect(sameAllocation(lines, [{ purchaseId: 'b', amount: 5 }, { purchaseId: 'a', amount: 10 }])).toBe(false);
    expect(sameAllocation(lines, [{ purchaseId: 'a', amount: 10 }])).toBe(false);
    expect(sameAllocation(lines, [{ purchaseId: 'a', amount: 10 }, { purchaseId: 'b', amount: 5.01 }])).toBe(false);
  });
});

describe('qué cuotas cubre la parte de un pago, según su fecha', () => {
  const weekly = (firstDate: string, payments: { amount: number; paymentDate: string }[] = []) =>
    purchaseOf(1_200_000, payments, { frequency: 'WEEKLY', installment: 600_000, firstDate });

  it('un pago anterior a la primera cuota no la cubre: baja la deuda y recorta las últimas', () => {
    expect(installmentEffect(weekly('2026-12-31'), 600_000, '2026-12-24', now)).toEqual({
      installmentsPending: 2,
      installmentsPaid: 0,
      installmentsCovered: 0,
      installmentsLeft: 1,
    });
  });

  it('desde el día de la primera cuota, el pago cubre cuotas en orden', () => {
    expect(installmentEffect(weekly('2026-12-17'), 600_000, '2026-12-24', now)).toEqual({
      installmentsPending: 2,
      installmentsPaid: 0,
      installmentsCovered: 1,
      installmentsLeft: 1,
    });
    expect(installmentEffect(weekly('2026-12-17', [{ amount: 600_000, paymentDate: '2026-12-17' }]), 600_000, '2026-12-24', now)).toEqual({
      installmentsPending: 1,
      installmentsPaid: 1,
      installmentsCovered: 1,
      installmentsLeft: 0,
    });
  });

  it('sin plan no habla de cuotas', () => {
    expect(installmentEffect(purchaseOf(450_000), 100_000, '2026-12-24', now)).toEqual({
      installmentsPending: 0,
      installmentsPaid: 0,
      installmentsCovered: 0,
      installmentsLeft: 0,
    });
  });
});
