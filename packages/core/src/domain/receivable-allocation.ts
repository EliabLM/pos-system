export interface AllocatableReceivable {
  id: string;
  balance: number;
  dueDate: string | null;
  date: string;
}

export interface ReceivableAllocationLine {
  id: string;
  balance: number;
  amount: number;
  remaining: number;
}

const cents = (amount: number) => Math.round(amount * 100);

export function byDueThenDate(a: AllocatableReceivable, b: AllocatableReceivable): number {
  if (a.dueDate !== b.dueDate) {
    if (a.dueDate === null) return 1;
    if (b.dueDate === null) return -1;
    return a.dueDate.localeCompare(b.dueDate);
  }
  return a.date.localeCompare(b.date) || a.id.localeCompare(b.id);
}

export function receivableTotal(debts: AllocatableReceivable[]): number {
  return debts.reduce((sum, debt) => sum + Math.max(cents(debt.balance), 0), 0) / 100;
}

export function allocateReceivable(debts: AllocatableReceivable[], amount: number): ReceivableAllocationLine[] {
  let left = Math.max(cents(amount), 0);
  return [...debts]
    .filter((debt) => cents(debt.balance) > 0)
    .sort(byDueThenDate)
    .map((debt) => {
      const balance = cents(debt.balance);
      const paying = Math.min(left, balance);
      left -= paying;
      return { id: debt.id, balance: balance / 100, amount: paying / 100, remaining: (balance - paying) / 100 };
    });
}

export function sameReceivableAllocation(
  lines: Pick<ReceivableAllocationLine, 'id' | 'amount'>[],
  expected: { saleId: string; amount: number }[],
): boolean {
  const paying = lines.filter((line) => cents(line.amount) > 0);
  return (
    paying.length === expected.length &&
    paying.every((line, index) => line.id === expected[index]?.saleId && cents(line.amount) === cents(expected[index]?.amount ?? NaN))
  );
}
