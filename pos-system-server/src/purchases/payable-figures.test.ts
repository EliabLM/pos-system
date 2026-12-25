import { describe, expect, it } from 'vitest';
import { accountsPayableOf, upcomingWindow, type PayableDebt } from '@pos/core/payable-figures';
import { purchasePayable, type PayablePurchase } from '@pos/core/purchase-payable';

const day = (value: string) => new Date(`${value}T00:00:00.000Z`);
const today = '2026-12-24';
const now = new Date('2026-12-24T15:00:00.000Z');

type Plan = { frequency: 'ONCE' | 'WEEKLY'; installment: number | null; firstDate: string } | null;

const debt = (
  supplier: { id: string; name: string; isActive?: boolean },
  total: number,
  payments: { amount: number; paymentDate: string }[],
  plan: Plan,
  discounts: number[] = [],
): PayableDebt => {
  const purchase: PayablePurchase = {
    status: 'RECEIVED',
    total,
    paymentsTracked: true,
    payments: payments.map((payment) => ({ amount: payment.amount, paymentDate: day(payment.paymentDate) })),
    discounts: discounts.map((amount) => ({ amount })),
    planFrequency: plan?.frequency ?? null,
    planInstallment: plan?.installment ?? null,
    planFirstDate: plan ? day(plan.firstDate) : null,
  };
  return {
    supplier: { id: supplier.id, name: supplier.name, taxId: null, isActive: supplier.isActive ?? true },
    payable: purchasePayable(purchase, now),
  };
};

const sabana = { id: 's1', name: 'Distribuidora La Sabana' };
const lacteos = { id: 's2', name: 'Lácteos Pradera Verde' };
const granja = { id: 's3', name: 'Granja Alta' };
const empaques = { id: 's4', name: 'Empaques del Valle', isActive: false };

describe('ventana de los próximos 7 días', () => {
  it('va de hoy a siete días después, en días de Colombia', () => {
    expect(upcomingWindow(now)).toEqual({ from: '2026-12-24', to: '2026-12-31' });
  });

  it('a las 11 de la noche en Colombia sigue siendo el mismo día', () => {
    expect(upcomingWindow(new Date('2026-12-25T03:30:00.000Z'))).toEqual({ from: '2026-12-24', to: '2026-12-31' });
  });
});

describe('cuentas por pagar de una organización', () => {
  const debts: PayableDebt[] = [
    debt(sabana, 3_400_000, [{ amount: 1_000_000, paymentDate: '2026-12-12' }], {
      frequency: 'WEEKLY',
      installment: 600_000,
      firstDate: '2026-12-19',
    }),
    debt(sabana, 450_000, [], null),
    debt(lacteos, 280_000, [], { frequency: 'ONCE', installment: null, firstDate: '2026-12-20' }),
    debt(granja, 1_000_000, [], { frequency: 'WEEKLY', installment: 500_000, firstDate: '2026-12-30' }),
    debt(empaques, 400_000, [], null),
  ];
  const result = accountsPayableOf(debts, now);

  it('el total suma los saldos de todos los proveedores, también los desactivados', () => {
    expect(result.summary.total).toBe(2_400_000 + 450_000 + 280_000 + 1_000_000 + 400_000);
    expect(result.summary.suppliers).toBe(4);
  });

  it('lo vencido suma las cuotas sin cubrir y cuenta los proveedores con algo vencido', () => {
    expect(result.summary.overdue).toBe(600_000 + 280_000);
    expect(result.summary.overdueSuppliers).toBe(2);
  });

  it('los próximos 7 días no incluyen lo vencido ni lo que vence después', () => {
    expect(result.summary.upcoming).toEqual({ amount: 600_000 + 500_000, count: 2, from: '2026-12-24', to: '2026-12-31' });
  });

  it('una cuota que vence hoy cuenta como próxima y la del octavo día no', () => {
    const edge = accountsPayableOf(
      [
        debt(sabana, 100_000, [], { frequency: 'ONCE', installment: null, firstDate: '2026-12-24' }),
        debt(lacteos, 70_000, [], { frequency: 'ONCE', installment: null, firstDate: '2026-12-31' }),
        debt(granja, 50_000, [], { frequency: 'ONCE', installment: null, firstDate: '2027-01-01' }),
      ],
      now,
    );

    expect(edge.summary.upcoming.amount).toBe(170_000);
    expect(edge.summary.upcoming.count).toBe(2);
    expect(edge.summary.overdue).toBe(0);
  });

  it('los proveedores van primero con algo vencido y luego por saldo, con su próxima fecha', () => {
    expect(result.suppliers.map(({ supplier, balance, overdue, next }) => [supplier.name, balance, overdue, next])).toEqual([
      ['Distribuidora La Sabana', 2_850_000, 600_000, { dueDate: '2026-12-26', amount: 600_000 }],
      ['Lácteos Pradera Verde', 280_000, 280_000, null],
      ['Granja Alta', 1_000_000, 0, { dueDate: '2026-12-30', amount: 500_000 }],
      ['Empaques del Valle', 400_000, 0, null],
    ]);
    expect(result.suppliers[3]?.supplier.isActive).toBe(false);
  });

  it('un proveedor sin saldo no aparece y sin nada pendiente el resumen queda en cero', () => {
    const paid = accountsPayableOf([debt(sabana, 100_000, [{ amount: 100_000, paymentDate: today }], null)], now);

    expect(paid.suppliers).toEqual([]);
    expect(paid.summary).toEqual({
      total: 0,
      overdue: 0,
      overdueSuppliers: 0,
      suppliers: 0,
      upcoming: { amount: 0, count: 0, from: '2026-12-24', to: '2026-12-31' },
    });
  });

  it('una rebaja baja el saldo y el total, y una compra cubierta por rebajas no suma', () => {
    const discounted = accountsPayableOf(
      [
        debt(sabana, 640_000, [{ amount: 240_000, paymentDate: '2026-12-01' }], null, [50_000]),
        debt(lacteos, 280_000, [], null, [280_000]),
      ],
      now,
    );

    expect(discounted.summary.total).toBe(350_000);
    expect(discounted.suppliers.map(({ supplier, balance }) => [supplier.name, balance])).toEqual([
      ['Distribuidora La Sabana', 350_000],
    ]);
  });

  it('una compra pendiente o sin datos de pago no suma', () => {
    const pending = purchasePayable(
      { status: 'PENDING', total: 900_000, paymentsTracked: true, payments: [], discounts: [], planFrequency: null, planInstallment: null, planFirstDate: null },
      now,
    );
    const noData = purchasePayable(
      { status: 'RECEIVED', total: 865_000, paymentsTracked: false, payments: [], discounts: [], planFrequency: null, planInstallment: null, planFirstDate: null },
      now,
    );
    const none = accountsPayableOf(
      [
        { supplier: { id: 's1', name: 'A', taxId: null, isActive: true }, payable: pending },
        { supplier: { id: 's1', name: 'A', taxId: null, isActive: true }, payable: noData },
      ],
      now,
    );

    expect(none.summary.total).toBe(0);
    expect(none.suppliers).toEqual([]);
  });
});
