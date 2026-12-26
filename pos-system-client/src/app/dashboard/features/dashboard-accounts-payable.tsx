'use client';

import Link from 'next/link';
import {
  IconChevronRight,
  IconWallet,
} from '@tabler/icons-react';
import type { AccountsPayableSummary } from '@pos/dto-types';
import { useStore } from '@/store';
import { useAccountsPayableSummary } from '@/hooks/useAccountsPayable';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { formatPurchaseMoney } from '../purchases/features/purchase-payments';
import { countText } from '../accounts-payable/features/accounts-payable';

const installmentsText = (count: number): string =>
  count === 0
    ? 'Ninguna cuota'
    : count === 1
      ? '1 cuota'
      : `${count} cuotas`;

export const Figure = ({
  label,
  value,
  hint,
  testId,
  danger,
}: {
  label: string;
  value: number;
  hint: string;
  testId: string;
  danger?: boolean;
}) => (
  <div
    className={cn(
      'min-w-[9.5rem] flex-1 rounded-lg p-3',
      danger ? 'bg-red-500/10' : 'bg-muted'
    )}
  >
    <p
      className={cn(
        'text-xs sm:text-sm',
        danger ? 'text-red-600 dark:text-red-400' : 'text-muted-foreground'
      )}
    >
      {label}
    </p>
    <p
      data-testid={testId}
      className={cn(
        'text-xl font-bold tabular-nums sm:text-2xl',
        danger && 'text-red-600 dark:text-red-400'
      )}
    >
      {formatPurchaseMoney(value)}
    </p>
    <p className="text-xs text-muted-foreground">{hint}</p>
  </div>
);

export const AccountsPayableCard = ({
  overdue,
  overdueSuppliers,
  upcoming,
}: Pick<AccountsPayableSummary, 'overdue' | 'overdueSuppliers' | 'upcoming'>) =>
  overdue === 0 && upcoming.amount === 0 ? null : (
    <Card data-testid="dashboard-accounts-payable">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base sm:text-lg">
          <IconWallet
            className="h-4 w-4 sm:h-5 sm:w-5 text-green-600"
            aria-hidden="true"
          />
          Cuentas por pagar
        </CardTitle>
        <CardDescription className="text-xs sm:text-sm">
          Lo que debes a proveedores. No cambia con el filtro de tienda.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-3">
        <div className="flex flex-wrap gap-3">
          {overdue > 0 && (
            <Figure
              testId="dashboard-payable-overdue"
              label="Vencido"
              value={overdue}
              hint={countText(overdueSuppliers)}
              danger
            />
          )}
          <Figure
            testId="dashboard-payable-upcoming"
            label="Próximos 7 días"
            value={upcoming.amount}
            hint={
              overdue > 0 ? installmentsText(upcoming.count) : 'Nada vencido'
            }
          />
        </div>

        <Button asChild variant="outline" className="w-full">
          <Link href="/dashboard/accounts-payable">
            Ver cuentas por pagar
            <IconChevronRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </Button>
      </CardContent>
    </Card>
  );

export function DashboardAccountsPayable() {
  const user = useStore((state) => state.user);
  const { data } = useAccountsPayableSummary(user?.role === 'OWNER');

  if (user?.role !== 'OWNER' || !data) return null;

  return <AccountsPayableCard {...data} />;
}
