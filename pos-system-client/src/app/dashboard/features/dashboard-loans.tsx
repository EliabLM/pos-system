'use client';

import Link from 'next/link';
import { IconBuildingBank, IconChevronRight } from '@tabler/icons-react';
import type { LoansSummary } from '@pos/dto-types';
import { useStore } from '@/store';
import { useLoansSummary } from '@/hooks/useLoans';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { formatLoanMoney } from '../loans/features/loan-format';
import { dueLineText, moreLinesText, overdueHint, todayHint } from '../loans/features/loan-due-text';
import { Figure } from './dashboard-accounts-payable';

const MAX_LINES = 3;

export const LoansCard = ({ withPlan, overdue, today, upcoming }: Pick<LoansSummary, 'withPlan' | 'overdue' | 'today' | 'upcoming'>) => {
  if (withPlan === 0) return null;
  const lines = upcoming.lines.slice(0, MAX_LINES);
  const hidden = upcoming.lines.length - lines.length;

  return (
    <Card data-testid="dashboard-loans">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base sm:text-lg">
          <IconBuildingBank className="h-4 w-4 sm:h-5 sm:w-5 text-green-600" aria-hidden="true" />
          Préstamos
        </CardTitle>
        <CardDescription className="text-xs sm:text-sm">
          Aparte de proveedores. No cambia con el filtro de tienda.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-3">
        <div className="flex flex-wrap gap-3">
          <Figure
            testId="dashboard-loans-overdue"
            label="Vencido"
            value={overdue.amount}
            hint={overdueHint(overdue)}
            danger={overdue.amount > 0}
          />
          <Figure
            testId="dashboard-loans-today"
            label="Cuota de hoy"
            value={today.amount}
            hint={todayHint(today.count)}
          />
        </div>

        <div className="space-y-1 rounded-lg border p-3 text-xs sm:text-sm" data-testid="dashboard-loans-upcoming">
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-muted-foreground">Próximos 7 días</p>
            <p className="font-semibold tabular-nums" data-testid="dashboard-loans-upcoming-amount">
              {formatLoanMoney(upcoming.amount)}
            </p>
          </div>
          {upcoming.count === 0 ? (
            <p className="text-muted-foreground">Ninguna cuota</p>
          ) : (
            lines.map((line) => (
              <p key={line.loanId} className="text-muted-foreground" data-testid="dashboard-loans-line">
                <span className="font-semibold text-foreground">{line.lender}</span>
                {dueLineText(line).slice(line.lender.length)}
              </p>
            ))
          )}
          {hidden > 0 && <p className="text-muted-foreground">{moreLinesText(hidden)}</p>}
        </div>

        <Button asChild variant="outline" className="w-full">
          <Link href="/dashboard/loans">
            Ver préstamos
            <IconChevronRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </Button>
      </CardContent>
    </Card>
  );
};

export function DashboardLoans() {
  const user = useStore((state) => state.user);
  const { data } = useLoansSummary(user?.role === 'OWNER');

  if (user?.role !== 'OWNER' || !data) return null;

  return <LoansCard {...data} />;
}
