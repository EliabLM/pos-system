import { formatPurchaseMoney } from '../../purchases/features/purchase-payments';

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'] as const;

const parts = (day: string) => {
  const [year = '', month = '1', date = '1'] = day.split('-');
  return { year, month: MONTHS[Number(month) - 1] ?? '', date: Number(date) };
};

export function shortDay(day: string, withYear = false): string {
  const { year, month, date } = parts(day);
  return `${date} ${month}${withYear ? ` ${year}` : ''}`;
}

export function upcomingText({ from, to }: { from: string; to: string }): string {
  const start = parts(from);
  const end = parts(to);
  const range =
    start.month === end.month && start.year === end.year
      ? `Del ${start.date} al ${end.date} ${end.month}`
      : `Del ${start.date} ${start.month} al ${end.date} ${end.month}`;
  return `${range} · sin lo vencido`;
}

export const countText = (count: number): string => (count === 1 ? '1 proveedor' : `${count} proveedores`);

export function nextDueText({
  overdue,
  next,
}: {
  overdue: number;
  next: { dueDate: string; amount: number } | null;
}): string {
  if (next) return `${shortDay(next.dueDate)} · ${formatPurchaseMoney(next.amount)}`;
  return overdue > 0 ? '—' : 'Sin plan';
}

const TONES = {
  warning: 'border-transparent bg-amber-500/10 text-amber-700 dark:text-amber-400',
  danger: 'border-transparent bg-red-500/10 text-red-600 dark:text-red-400',
} as const;

export function debtStateOf({ overdue }: { overdue: number }): { label: string; className: string } {
  return overdue > 0 ? { label: 'Vencida', className: TONES.danger } : { label: 'Con saldo', className: TONES.warning };
}

const EVERY = { WEEKLY: 'cada semana', BIWEEKLY: 'cada 15 días', MONTHLY: 'cada mes' } as const;

export function debtPlanText(debt: {
  plan: { frequency: 'ONCE' | 'WEEKLY' | 'BIWEEKLY' | 'MONTHLY'; installmentAmount: number | null; firstDate: string } | null;
  notes: string | null;
  kind: 'PURCHASE' | 'OPENING_BALANCE';
}): string {
  const { plan } = debt;
  const note = debt.kind === 'OPENING_BALANCE' ? debt.notes : null;
  if (!plan) return note ? `${note} · sin plan` : 'Sin plan';
  const text =
    plan.frequency === 'ONCE'
      ? `Plan: una sola vez, el ${shortDay(plan.firstDate)}`
      : `Plan: ${formatPurchaseMoney(plan.installmentAmount ?? 0)} ${EVERY[plan.frequency]}`;
  return note ? `${note} · ${text.toLowerCase().replace('plan:', 'plan')}` : text;
}

export const paidAndDiscounted = (debt: { paid: number; discounted: number }): number =>
  (Math.round(debt.paid * 100) + Math.round(debt.discounted * 100)) / 100;
