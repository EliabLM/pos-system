'use client';

import Link from 'next/link';
import { IconChevronRight, IconCoins, IconRefresh } from '@tabler/icons-react';
import type { AccountsReceivable } from '@pos/dto-types';
import { useStore } from '@/store';
import { useAccountsReceivable } from '@/hooks/useAccountsReceivable';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { formatPurchaseMoney } from '../purchases/features/purchase-payments';
import { overdueHint } from '../accounts-receivable/features/accounts-receivable';

type Summary = Pick<AccountsReceivable['summary'], 'total' | 'overdue' | 'overdueCustomers' | 'withoutCustomer'> &
  Partial<Pick<AccountsReceivable['summary'], 'customers'>>;

const Header = () => (
  <CardHeader>
    <CardTitle className="flex items-center gap-2 text-base sm:text-lg">
      <IconCoins className="h-4 w-4 sm:h-5 sm:w-5 text-blue-600" aria-hidden="true" />
      Cuentas por cobrar
    </CardTitle>
    <CardDescription className="text-xs sm:text-sm">Lo que te deben tus clientes.</CardDescription>
  </CardHeader>
);

const Row = ({
  label,
  hint,
  value,
  testId,
  danger,
}: {
  label: string;
  hint: string;
  value: number;
  testId: string;
  danger?: boolean;
}) => (
  <div
    className={cn('flex items-center justify-between gap-3 rounded-lg p-3', danger ? 'bg-red-500/10' : 'bg-muted')}
  >
    <div className="min-w-0">
      <p className={cn('text-xs sm:text-sm', danger ? 'text-red-600 dark:text-red-400' : 'text-muted-foreground')}>
        {label}
      </p>
      <p className="text-xs text-muted-foreground">{hint}</p>
    </div>
    <p
      data-testid={testId}
      className={cn(
        'shrink-0 text-xl font-bold tabular-nums sm:text-2xl',
        danger && 'text-red-600 dark:text-red-400'
      )}
    >
      {formatPurchaseMoney(value)}
    </p>
  </div>
);

export const AccountsReceivableCard = (summary: Summary) => (
  <Card data-testid="dashboard-accounts-receivable">
    <Header />
    <CardContent className="space-y-3">
      <Row
        testId="dashboard-receivable-total"
        label="Total por cobrar"
        hint="Te deben tus clientes"
        value={summary.total}
      />
      <Row
        testId="dashboard-receivable-overdue"
        label="Vencido"
        hint={overdueHint(summary)}
        value={summary.overdue}
        danger
      />
      <Button asChild variant="outline" className="w-full">
        <Link href="/dashboard/accounts-receivable">
          Ver cuentas por cobrar
          <IconChevronRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </Button>
    </CardContent>
  </Card>
);

export const AccountsReceivableCardLoading = () => (
  <Card data-testid="dashboard-accounts-receivable-loading" aria-busy="true">
    <Header />
    <CardContent className="space-y-3">
      <Skeleton className="h-[60px] w-full rounded-lg" />
      <Skeleton className="h-[60px] w-full rounded-lg" />
    </CardContent>
  </Card>
);

export const AccountsReceivableCardError = ({ onRetry }: { onRetry: () => void }) => (
  <Card data-testid="dashboard-accounts-receivable-error">
    <Header />
    <CardContent className="space-y-3">
      <p className="text-sm text-muted-foreground" role="alert">
        No se pudo cargar lo que te deben.
      </p>
      <Button type="button" variant="outline" size="sm" onClick={onRetry}>
        <IconRefresh className="h-4 w-4" aria-hidden="true" />
        Reintentar
      </Button>
    </CardContent>
  </Card>
);

export type ReceivableCardState = 'loading' | 'error' | 'ready';

export const cardStateOf = ({
  hasData,
  isError,
  isPlaceholderData,
}: {
  hasData: boolean;
  isError: boolean;
  isPlaceholderData: boolean;
}): ReceivableCardState => {
  if (isError) return 'error';
  return hasData && !isPlaceholderData ? 'ready' : 'loading';
};

export function DashboardAccountsReceivable({ selectedStoreId }: { selectedStoreId?: string | undefined }) {
  const user = useStore((state) => state.user);
  const isMember = user?.role === 'OWNER' || user?.role === 'ADMIN';
  const { data, isError, isPlaceholderData, refetch } = useAccountsReceivable({
    storeId: user?.role === 'OWNER' ? selectedStoreId : undefined,
    enabled: isMember,
  });

  if (!isMember) return null;
  const state = cardStateOf({ hasData: !!data, isError, isPlaceholderData });
  if (state === 'error') return <AccountsReceivableCardError onRetry={() => void refetch()} />;
  if (state === 'loading' || !data) return <AccountsReceivableCardLoading />;
  return <AccountsReceivableCard {...data.summary} />;
}
