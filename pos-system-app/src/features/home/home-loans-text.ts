import type { LoansSummary } from '@pos/dto-types';

import { loanMoney } from '@/features/loans/loan-draft';

type Line = LoansSummary['upcoming']['lines'][number];

const CADENCE: Record<Line['frequency'], [string, string]> = {
  DAILY: ['diaria', 'diarias'],
  WEEKLY: ['semanal', 'semanales'],
  BIWEEKLY: ['quincenal', 'quincenales'],
  MONTHLY: ['mensual', 'mensuales'],
};

const cuotas = (count: number) => (count === 1 ? '1 cuota' : `${count} cuotas`);

export const overdueHint = (count: number) => (count === 0 ? 'Nada vencido' : cuotas(count));

export function todayHint({ today, upcoming }: Pick<LoansSummary, 'today' | 'upcoming'>): string {
  if (today.count === 0) return 'Ninguna cuota';
  const owners = upcoming.lines.filter((line) => line.firstDate === upcoming.from);
  const [only] = owners;
  if (only && owners.length === 1) return only.lender;
  return owners.length > 1 ? `${owners.length} préstamos` : cuotas(today.count);
}

const lineText = (line: Line): string => {
  const cadence = CADENCE[line.frequency][line.count === 1 ? 0 : 1];
  const each = line.installmentAmount === null ? '' : ` de ${loanMoney.format(line.installmentAmount)}`;
  return `${cuotas(line.count)} ${cadence}${each}, ${line.lender}`;
};

export function upcomingLine(upcoming: Pick<LoansSummary['upcoming'], 'count' | 'lines'>): string {
  const [first, ...others] = upcoming.lines;
  if (upcoming.count === 0 || !first) return 'Ninguna cuota';
  if (others.length === 0) return lineText(first);
  return `${lineText(first)} y ${others.length === 1 ? '1 préstamo más' : `${others.length} préstamos más`}`;
}
