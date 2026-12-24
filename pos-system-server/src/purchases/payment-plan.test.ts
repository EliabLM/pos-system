import { describe, expect, it } from 'vitest';
import { scheduleInstallments } from '@pos/core/payment-plan';
import { purchasePayable, type PayablePurchase } from '@pos/core/purchase-payable';

const at = (iso: string) => new Date(iso);
const day = (value: string) => new Date(`${value}T00:00:00.000Z`);

const received = (
  total: number,
  payments: { amount: number; paymentDate: string }[],
  plan: { frequency: 'ONCE' | 'WEEKLY' | 'BIWEEKLY' | 'MONTHLY'; installment: number | null; firstDate: string } | null,
  discounts: number[] = [],
): PayablePurchase => ({
  status: 'RECEIVED',
  total,
  paymentsTracked: true,
  payments: payments.map((payment) => ({ amount: payment.amount, paymentDate: day(payment.paymentDate) })),
  discounts: discounts.map((amount) => ({ amount })),
  planFrequency: plan?.frequency ?? null,
  planInstallment: plan?.installment ?? null,
  planFirstDate: plan ? day(plan.firstDate) : null,
});

describe('plan de pagos de una compra', () => {
  describe('ejemplo de referencia del spec #761', () => {
    const weekly = { frequency: 'WEEKLY' as const, installment: 600_000, firstDate: '2026-12-19' };
    const initial = { amount: 1_000_000, paymentDate: '2026-12-12' };
    const paidOn = ['2026-12-19', '2026-12-26', '2027-01-02', '2027-01-05'];
    const installment = (number: number) => ({ amount: 600_000, paymentDate: paidOn[number - 1] ?? '' });
    const fifthOfJanuary = at('2027-01-05T15:30:00.000Z');

    it('el pago inicial deja $ 2.400.000 y el plan lo cubre con cuatro cuotas semanales de $ 600.000', () => {
      const payable = purchasePayable(received(3_400_000, [initial], weekly), at('2026-12-18T15:00:00.000Z'));

      expect(payable.balance).toBe(2_400_000);
      expect(payable.installments.map(({ dueDate, amount }) => [dueDate, amount])).toEqual([
        ['2026-12-19', 600_000],
        ['2026-12-26', 600_000],
        ['2027-01-02', 600_000],
        ['2027-01-09', 600_000],
      ]);
    });

    it('cada cuota pagada baja el saldo como en la tabla: 1.800.000, 1.200.000, 600.000 y 0', () => {
      const balances = [1, 2, 3, 4].map(
        (paid) =>
          purchasePayable(
            received(3_400_000, [initial, ...[1, 2, 3, 4].slice(0, paid).map(installment)], weekly),
            fifthOfJanuary,
          ).balance,
      );

      expect(balances).toEqual([1_800_000, 1_200_000, 600_000, 0]);
    });

    it('el 5 de enero, con los pagos anteriores anotados, muestra $ 600.000, nada vencido y la próxima cuota el 9 de enero', () => {
      const payable = purchasePayable(received(3_400_000, [initial, installment(1), installment(2), installment(3)], weekly), fifthOfJanuary);

      expect(payable).toMatchObject({
        paid: 2_800_000,
        balance: 600_000,
        paymentStatus: 'OWING',
        overdue: 0,
        nextInstallment: { dueDate: '2027-01-09', amount: 600_000 },
      });
      expect(payable.installments.map(({ status }) => status)).toEqual(['PAID', 'PAID', 'PAID', 'UPCOMING']);
    });

    it('da lo mismo si el plan se define antes de anotar los pagos o después: nada vencido y la próxima el 9 de enero', () => {
      const payments = [initial, installment(1), installment(2), installment(3)];
      const planFirst = purchasePayable(received(3_400_000, payments, weekly), fifthOfJanuary);
      const paymentsFirst = purchasePayable(received(3_400_000, [...payments].reverse(), weekly), fifthOfJanuary);

      expect(paymentsFirst).toEqual(planFirst);
      expect(paymentsFirst).toMatchObject({ overdue: 0, nextInstallment: { dueDate: '2027-01-09', amount: 600_000 } });
    });

    it('con la cuota 4 pagada la compra queda pagada, sin próxima cuota', () => {
      const payable = purchasePayable(
        received(3_400_000, [initial, installment(1), installment(2), installment(3), installment(4)], weekly),
        fifthOfJanuary,
      );

      expect(payable).toMatchObject({ balance: 0, paymentStatus: 'PAID', overdue: 0, nextInstallment: null });
    });
  });

  describe('cuotas', () => {
    it('la última cuota es lo que reste', () => {
      expect(
        scheduleInstallments({ frequency: 'WEEKLY', installmentAmount: 600_000, firstDate: '2026-12-19' }, 2_120_000),
      ).toEqual([
        { dueDate: '2026-12-19', amount: 600_000 },
        { dueDate: '2026-12-26', amount: 600_000 },
        { dueDate: '2027-01-02', amount: 600_000 },
        { dueDate: '2027-01-09', amount: 320_000 },
      ]);
    });

    it('quincenal son 15 días', () => {
      expect(
        scheduleInstallments({ frequency: 'BIWEEKLY', installmentAmount: 500_000, firstDate: '2027-01-01' }, 1_500_000).map(
          ({ dueDate }) => dueDate,
        ),
      ).toEqual(['2027-01-01', '2027-01-16', '2027-01-31']);
    });

    it('mensual conserva el día y, si el mes no lo tiene, usa el último', () => {
      expect(
        scheduleInstallments({ frequency: 'MONTHLY', installmentAmount: 1_000_000, firstDate: '2027-01-31' }, 4_500_000),
      ).toEqual([
        { dueDate: '2027-01-31', amount: 1_000_000 },
        { dueDate: '2027-02-28', amount: 1_000_000 },
        { dueDate: '2027-03-31', amount: 1_000_000 },
        { dueDate: '2027-04-30', amount: 1_000_000 },
        { dueDate: '2027-05-31', amount: 500_000 },
      ]);
      expect(
        scheduleInstallments({ frequency: 'MONTHLY', installmentAmount: 100, firstDate: '2028-01-30' }, 300).map(
          ({ dueDate }) => dueDate,
        ),
      ).toEqual(['2028-01-30', '2028-02-29', '2028-03-30']);
    });

    it('una sola vez es todo el saldo en una fecha', () => {
      expect(scheduleInstallments({ frequency: 'ONCE', installmentAmount: null, firstDate: '2027-01-15' }, 2_120_000)).toEqual([
        { dueDate: '2027-01-15', amount: 2_120_000 },
      ]);
    });

    it('con centavos, la última cuota es lo que reste sin perder un peso', () => {
      expect(
        scheduleInstallments({ frequency: 'WEEKLY', installmentAmount: 333_333.33, firstDate: '2027-01-01' }, 1_000_000).map(
          ({ amount }) => amount,
        ),
      ).toEqual([333_333.33, 333_333.33, 333_333.33, 0.01]);
    });
  });

  describe('lo que cubren los pagos y lo vencido', () => {
    const plan = { frequency: 'WEEKLY' as const, installment: 600_000, firstDate: '2027-01-10' };
    const after = (amount: number) => ({ amount, paymentDate: '2027-01-10' });

    it('pagar $ 400.000 de una cuota de $ 600.000 deja $ 200.000 vencidos al pasar la fecha', () => {
      const payable = purchasePayable(received(1_200_000, [after(400_000)], plan), at('2027-01-11T15:00:00.000Z'));

      expect(payable.overdue).toBe(200_000);
      expect(payable.installments).toEqual([
        { number: 1, dueDate: '2027-01-10', amount: 600_000, pending: 200_000, status: 'OVERDUE' },
        { number: 2, dueDate: '2027-01-17', amount: 600_000, pending: 600_000, status: 'UPCOMING' },
      ]);
    });

    it('pagar $ 800.000 adelanta $ 200.000 de la siguiente', () => {
      const payable = purchasePayable(received(1_200_000, [after(800_000)], plan), at('2027-01-11T15:00:00.000Z'));

      expect(payable.overdue).toBe(0);
      expect(payable.installments).toEqual([
        { number: 1, dueDate: '2027-01-10', amount: 600_000, pending: 0, status: 'PAID' },
        { number: 2, dueDate: '2027-01-17', amount: 600_000, pending: 400_000, status: 'UPCOMING' },
      ]);
      expect(payable.nextInstallment).toEqual({ dueDate: '2027-01-17', amount: 400_000 });
    });

    it('una cuota sin cubrir vence al terminar su día en Colombia', () => {
      const lastMinute = purchasePayable(received(1_200_000, [], plan), at('2027-01-11T04:59:59.000Z'));
      const nextDay = purchasePayable(received(1_200_000, [], plan), at('2027-01-11T05:00:00.000Z'));

      expect(lastMinute.overdue).toBe(0);
      expect(nextDay.overdue).toBe(600_000);
    });

    it('la primera fecha puede ser pasada: lo que ya venció sale vencido', () => {
      const payable = purchasePayable(received(1_200_000, [], plan), at('2027-01-20T15:00:00.000Z'));

      expect(payable.overdue).toBe(1_200_000);
      expect(payable.installments.map(({ status }) => status)).toEqual(['OVERDUE', 'OVERDUE']);
    });

    it('una compra sin plan nunca sale vencida', () => {
      const payable = purchasePayable(received(1_200_000, [], null), at('2030-01-01T15:00:00.000Z'));

      expect(payable).toMatchObject({ balance: 1_200_000, overdue: 0, plan: null, installments: [], nextInstallment: null });
    });

    it('un pago con fecha anterior a la primera cuota baja la base del plan y no cubre cuotas', () => {
      const payable = purchasePayable(received(1_200_000, [{ amount: 400_000, paymentDate: '2027-01-09' }], plan), at('2027-01-11T15:00:00.000Z'));

      expect(payable.installments).toEqual([
        { number: 1, dueDate: '2027-01-10', amount: 600_000, pending: 600_000, status: 'OVERDUE' },
        { number: 2, dueDate: '2027-01-17', amount: 200_000, pending: 200_000, status: 'UPCOMING' },
      ]);
    });

    it('corregir un pago anterior al plan cambia las últimas cuotas', () => {
      const weekly = { frequency: 'WEEKLY' as const, installment: 600_000, firstDate: '2026-12-19' };
      const before = (amount: number) => ({ amount, paymentDate: '2026-12-12' });
      const today = at('2026-12-15T15:00:00.000Z');

      const original = purchasePayable(received(3_400_000, [before(1_000_000)], weekly), today);
      const corrected = purchasePayable(received(3_400_000, [before(800_000)], weekly), today);

      expect(original.installments.map(({ amount }) => amount)).toEqual([600_000, 600_000, 600_000, 600_000]);
      expect(corrected.installments.map(({ amount }) => amount)).toEqual([600_000, 600_000, 600_000, 600_000, 200_000]);
    });

    it('el plan trae su regla: valor, frecuencia y primera fecha', () => {
      expect(purchasePayable(received(1_200_000, [], plan), at('2027-01-05T15:00:00.000Z')).plan).toEqual({
        frequency: 'WEEKLY',
        installmentAmount: 600_000,
        firstDate: '2027-01-10',
      });
    });
  });

  describe('rebajas del proveedor', () => {
    const weekly = { frequency: 'WEEKLY' as const, installment: 600_000, firstDate: '2026-12-19' };
    const initial = { amount: 1_000_000, paymentDate: '2026-12-12' };
    const today = at('2026-12-24T15:00:00.000Z');

    it('bajan el saldo sin contar como pago', () => {
      const payable = purchasePayable(received(3_400_000, [initial], null, [280_000]), today);

      expect(payable).toMatchObject({ paid: 1_000_000, discounted: 280_000, balance: 2_120_000, paymentStatus: 'OWING' });
    });

    it('cambian las últimas cuotas: la rebaja de $ 280.000 deja la última en $ 320.000 y lo vencido en $ 600.000', () => {
      const payable = purchasePayable(received(3_400_000, [initial], weekly, [280_000]), today);

      expect(payable.installments.map(({ dueDate, amount, status }) => [dueDate, amount, status])).toEqual([
        ['2026-12-19', 600_000, 'OVERDUE'],
        ['2026-12-26', 600_000, 'UPCOMING'],
        ['2027-01-02', 600_000, 'UPCOMING'],
        ['2027-01-09', 320_000, 'UPCOMING'],
      ]);
      expect(payable).toMatchObject({ overdue: 600_000, nextInstallment: { dueDate: '2026-12-26', amount: 600_000 } });
    });

    it('no cubren cuotas: con una rebaja y un pago de $ 400.000 siguen $ 200.000 vencidos en la primera', () => {
      const small = { frequency: 'WEEKLY' as const, installment: 600_000, firstDate: '2026-12-23' };
      const payable = purchasePayable(
        received(1_200_000, [{ amount: 400_000, paymentDate: '2026-12-23' }], small, [100_000]),
        today,
      );

      expect(payable.balance).toBe(700_000);
      expect(payable.installments.map(({ amount, pending }) => [amount, pending])).toEqual([
        [600_000, 200_000],
        [500_000, 500_000],
      ]);
      expect(payable.overdue).toBe(200_000);
    });

    it('suman varias y una que cubre todo el saldo deja la compra pagada, sin cuotas', () => {
      const payable = purchasePayable(received(500_000, [{ amount: 200_000, paymentDate: '2026-12-12' }], weekly, [100_000, 200_000]), today);

      expect(payable).toMatchObject({ paid: 200_000, discounted: 300_000, balance: 0, paymentStatus: 'PAID', overdue: 0 });
      expect(payable.installments).toEqual([]);
      expect(payable.nextInstallment).toBeNull();
    });

    it('en una compra sin datos de pago o pendiente no cambian el saldo', () => {
      const noData = { ...received(1_000_000, [], null, [10_000]), paymentsTracked: false };
      const pending = { ...received(1_000_000, [], null, [10_000]), status: 'PENDING' as const };

      expect(purchasePayable(noData, today)).toMatchObject({ balance: 0, paymentStatus: 'NO_PAYMENT_DATA' });
      expect(purchasePayable(pending, today)).toMatchObject({ balance: 0, paymentStatus: null });
    });
  });
});
