import { formatLoanMoney } from './loan-format';

const VISIBLE = 6;
const DAY_MS = 24 * 60 * 60 * 1000;

export function visibleInstallments<T extends { status: string }>(installments: readonly T[]): T[] {
  const firstOpen = installments.findIndex((installment) => installment.status !== 'PAID');
  const start = firstOpen < 0 ? Math.max(installments.length - VISIBLE, 0) : Math.max(firstOpen - 1, 0);
  return installments.slice(start, start + VISIBLE);
}

export interface InstallmentWindow<T> {
  rows: T[];
  hiddenBeforeLast: number;
}

export function interestOnlyWindow<T extends { status: string }>(installments: readonly T[]): InstallmentWindow<T> {
  if (installments.length <= VISIBLE) return { rows: [...installments], hiddenBeforeLast: 0 };
  const last = installments[installments.length - 1] as T;
  const body = installments.slice(0, -1);
  const firstOpen = body.findIndex((installment) => installment.status !== 'PAID');
  const start = firstOpen < 0 ? Math.max(body.length - 3, 0) : Math.max(firstOpen - 1, 0);
  const rows = body.slice(start, start + 3);
  const hiddenBeforeLast = body.length - start - rows.length;
  return { rows: [...rows, last], hiddenBeforeLast };
}

export function overdueAgo(dueDate: string, today: string): string {
  const days = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${dueDate}T00:00:00Z`)) / DAY_MS);
  return days <= 1 ? 'Venció ayer' : `Venció hace ${days} días`;
}

export interface CoverLine {
  dueDate: string;
  covered: number;
  pending: number;
  status: 'OVERDUE' | 'UPCOMING';
}

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const longDay = (day: string) => {
  const [year, month, date] = day.split('-').map(Number);
  return `${date} ${MONTHS[(month ?? 1) - 1]} ${year}`;
};
const cents = (value: number) => Math.round(value * 100);

export function coverLabel(cover: CoverLine, today: string, count: number): string {
  const day = longDay(cover.dueDate);
  if (cover.pending > 0) {
    return `${day} · ${cents(cover.covered) * 2 === cents(cover.covered + cover.pending) ? 'la mitad' : 'una parte'}`;
  }
  if (count === 1 && cover.status === 'OVERDUE') return `${day} · la más vieja sin pagar`;
  if (cover.status === 'OVERDUE') return `${day} · vencida`;
  return `${day} · ${cover.dueDate === today ? 'hoy' : 'por venir'}`;
}

const SHOWN_COVERS = 4;

export function shownCovers<T extends CoverLine>(covers: readonly T[]): T[] {
  return covers.length <= SHOWN_COVERS ? [...covers] : covers.slice(0, SHOWN_COVERS - 1);
}

export function hiddenCoversText(covers: readonly CoverLine[]): string | null {
  if (covers.length <= SHOWN_COVERS) return null;
  const hidden = covers.slice(SHOWN_COVERS - 1);
  const total = hidden.reduce((sum, cover) => sum + cents(cover.covered), 0) / 100;
  const last = hidden[hidden.length - 1] as CoverLine;
  return `Y ${hidden.length} cuotas más, hasta el ${longDay(last.dueDate)}: ${formatLoanMoney(total)}.`;
}

export function coverFooter(covers: readonly CoverLine[], overdue: number, paysOff = false): string | null {
  const last = covers[covers.length - 1];
  if (!last) return null;
  if (paysOff) return 'El préstamo queda pagado.';
  if (last.pending > 0) {
    return `Quedan ${formatLoanMoney(last.pending)} pendientes de esa cuota; ${last.status === 'OVERDUE' ? 'sigue vencida' : 'vence el ' + longDay(last.dueDate)}.`;
  }
  const coveredOverdue = covers.filter((cover) => cover.status === 'OVERDUE').reduce((total, cover) => total + cents(cover.covered), 0);
  return overdue > 0 && coveredOverdue >= cents(overdue) ? 'Quedas al día.' : null;
}

interface MethodRef {
  id: string;
}

export function preferredMethod(
  loan: { payments?: readonly { paymentMethod: MethodRef }[]; disbursement: { paymentMethod: MethodRef } | null },
  options: readonly MethodRef[],
): string {
  const usable = (id: string | undefined) => (id && options.some((option) => option.id === id) ? id : null);
  return usable(loan.payments?.[0]?.paymentMethod.id) ?? usable(loan.disbursement?.paymentMethod.id) ?? '';
}
