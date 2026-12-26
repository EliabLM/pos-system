import type { LoansSummary } from '@pos/dto-types';
import { shortDay } from '../../accounts-payable/features/accounts-payable';
import { formatPurchaseMoney } from '../../purchases/features/purchase-payments';

export type DueLineView = LoansSummary['upcoming']['lines'][number];

type Frequency = DueLineView['frequency'];

const CADENCE: Record<Frequency, string> = {
  DAILY: 'diaria',
  WEEKLY: 'semanal',
  BIWEEKLY: 'quincenal',
  MONTHLY: 'mensual',
};

const plural = (frequency: Frequency): string => {
  const cadence = CADENCE[frequency];
  return cadence.endsWith('l') ? `${cadence}es` : `${cadence.slice(0, -1)}as`;
};

const cuotas = (count: number, frequency?: Frequency): string => {
  const noun = count === 1 ? 'cuota' : 'cuotas';
  if (!frequency) return `${count} ${noun}`;
  return `${count} ${noun} ${count === 1 ? CADENCE[frequency] : plural(frequency)}`;
};

const sameMonth = (a: string, b: string): boolean => a.slice(0, 7) === b.slice(0, 7);

export function dueLineText(line: DueLineView): string {
  const each = line.installmentAmount === null ? '' : ` de ${formatPurchaseMoney(line.installmentAmount)}`;
  const days =
    line.firstDate === line.lastDate
      ? `el ${shortDay(line.firstDate)}`
      : `del ${sameMonth(line.firstDate, line.lastDate) ? shortDay(line.firstDate).split(' ')[0] : shortDay(line.firstDate)} al ${shortDay(line.lastDate)}`;
  return `${line.lender} · ${cuotas(line.count, line.frequency)}${each}, ${days}`;
}

export function overdueHint(overdue: LoansSummary['overdue']): string {
  if (overdue.count === 0) return 'Nada vencido';
  const noun = overdue.count === 1 ? 'cuota' : 'cuotas';
  const [only, ...others] = overdue.lines;
  const whose = only && others.length === 0 ? only.lender : `${overdue.lines.length} préstamos`;
  return `${overdue.count} ${noun} de ${whose}`;
}

export const todayHint = (count: number): string => (count === 0 ? 'Ninguna cuota' : count === 1 ? '1 cuota' : `${count} cuotas`);

export function upcomingHint(upcoming: Pick<LoansSummary['upcoming'], 'count' | 'lines'>, todayCount: number): string {
  if (upcoming.count === 0) return 'Ninguna cuota';
  const [first] = upcoming.lines;
  const same = first !== undefined && upcoming.lines.every((line) => line.frequency === first.frequency);
  const text = cuotas(upcoming.count, same ? first.frequency : undefined);
  return todayCount > 0 ? `${text}, hoy incluida` : text;
}

export const moreLinesText = (count: number): string => (count === 1 ? 'y 1 préstamo más' : `y ${count} préstamos más`);
