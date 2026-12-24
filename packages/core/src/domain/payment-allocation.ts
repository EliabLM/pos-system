import { purchasePayable, type PayablePurchase, type PurchasePayable } from './purchase-payable.js';

export interface AllocatableDebt {
  id: string;
  date: string;
  payable: PurchasePayable;
}

export interface AllocationLine {
  purchaseId: string;
  amount: number;
  remaining: number;
  plan: boolean;
}

export interface InstallmentEffect {
  installmentsPending: number;
  installmentsPaid: number;
  installmentsCovered: number;
  installmentsLeft: number;
}

interface Slot {
  debtId: string;
  dueDate: string;
  debtDate: string;
  cents: number;
}

const cents = (amount: number) => Math.round(amount * 100);

const byDateThenId = (a: { date: string; id: string }, b: { date: string; id: string }) =>
  a.date.localeCompare(b.date) || a.id.localeCompare(b.id);

function slotsOf(debts: AllocatableDebt[]): Slot[] {
  const owing = debts.filter((debt) => debt.payable.paymentStatus === 'OWING' && cents(debt.payable.balance) > 0);
  const planned: Slot[] = [];
  const unplanned: Slot[] = [];
  for (const debt of owing) {
    const balanceCents = cents(debt.payable.balance);
    let scheduledCents = 0;
    if (debt.payable.plan) {
      for (const installment of debt.payable.installments) {
        const pending = cents(installment.pending);
        if (pending <= 0) continue;
        scheduledCents += pending;
        planned.push({ debtId: debt.id, dueDate: installment.dueDate, debtDate: debt.date, cents: pending });
      }
    }
    if (balanceCents > scheduledCents) {
      unplanned.push({ debtId: debt.id, dueDate: debt.date, debtDate: debt.date, cents: balanceCents - scheduledCents });
    }
  }
  const order = (a: Slot, b: Slot) =>
    a.dueDate.localeCompare(b.dueDate) || a.debtDate.localeCompare(b.debtDate) || a.debtId.localeCompare(b.debtId);
  return [...planned.sort(order), ...unplanned.sort(order)];
}

export function payableTotal(debts: AllocatableDebt[]): number {
  return slotsOf(debts).reduce((sum, slot) => sum + slot.cents, 0) / 100;
}

export function allocatePayment(debts: AllocatableDebt[], amount: number): AllocationLine[] {
  const ordered = [...debts].sort(byDateThenId);
  const byId = new Map(ordered.map((debt) => [debt.id, debt]));
  let leftCents = cents(amount);
  const lines = new Map<string, { cents: number }>();

  for (const slot of slotsOf(ordered)) {
    if (leftCents <= 0) break;
    const paying = Math.min(leftCents, slot.cents);
    leftCents -= paying;
    const line = lines.get(slot.debtId) ?? { cents: 0 };
    line.cents += paying;
    lines.set(slot.debtId, line);
  }

  return [...lines.entries()].map(([purchaseId, line]) => {
    const payable = byId.get(purchaseId)?.payable;
    return {
      purchaseId,
      amount: line.cents / 100,
      remaining: (cents(payable?.balance ?? 0) - line.cents) / 100,
      plan: Boolean(payable?.plan),
    };
  });
}

export function installmentEffect(purchase: PayablePurchase, amount: number, paymentDate: string, now: Date): InstallmentEffect {
  const before = purchasePayable(purchase, now);
  const after = purchasePayable(
    { ...purchase, payments: [...purchase.payments, { amount, paymentDate: new Date(`${paymentDate}T00:00:00.000Z`) }] },
    now,
  );
  const pending = (payable: PurchasePayable) => payable.installments.filter((installment) => cents(installment.pending) > 0).length;
  const paid = (payable: PurchasePayable) => payable.installments.filter((installment) => cents(installment.pending) === 0).length;
  const installmentsPending = pending(before);
  const installmentsLeft = pending(after);
  return {
    installmentsPending,
    installmentsPaid: paid(before),
    installmentsCovered: installmentsLeft === 0 ? installmentsPending : Math.max(paid(after) - paid(before), 0),
    installmentsLeft,
  };
}

export function sameAllocation(
  actual: Pick<AllocationLine, 'purchaseId' | 'amount'>[],
  expected: Pick<AllocationLine, 'purchaseId' | 'amount'>[],
): boolean {
  return (
    actual.length === expected.length &&
    actual.every((line, index) => line.purchaseId === expected[index]?.purchaseId && cents(line.amount) === cents(expected[index]?.amount ?? NaN))
  );
}
