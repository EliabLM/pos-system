import Link from 'next/link';
import { IconArrowDown, IconArrowUp, IconMinus, IconUserX } from '@tabler/icons-react';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { formatProfitLossMoney } from './profit-loss-money';

export const lostBalancesHref = (storeId?: string): string =>
  `/dashboard/accounts-receivable?filtro=perdidos${storeId ? `&tienda=${encodeURIComponent(storeId)}` : ''}`;

export interface LostBalancesSummary {
  writtenOff: number;
  recovered: number;
  lostBalances: number;
}

type Tone = 'loss' | 'gain' | 'neutral';

export interface LostBalancesView {
  label: string;
  amount: string;
  writtenOff: string;
  recovered: string;
  tone: Tone;
  detailed: boolean;
  note: string;
}

const signed = (value: number): string => {
  if (value < 0) return `− ${formatProfitLossMoney(Math.abs(value))}`;
  if (value > 0) return `+ ${formatProfitLossMoney(value)}`;
  return formatProfitLossMoney(0);
};

export function lostBalancesView({ writtenOff, recovered, lostBalances }: LostBalancesSummary): LostBalancesView {
  const detailed = writtenOff !== 0 || recovered !== 0;
  return {
    label: lostBalances > 0 ? '(+) Saldos perdidos' : '(-) Saldos perdidos',
    amount: signed(lostBalances),
    writtenOff: signed(-writtenOff),
    recovered: signed(recovered),
    tone: lostBalances < 0 ? 'loss' : lostBalances > 0 ? 'gain' : 'neutral',
    detailed,
    note: detailed
      ? 'Lo dado por perdido en el período, menos lo recuperado.'
      : 'Nada dado por perdido ni recuperado en el período.',
  };
}

const TONE_TEXT: Record<Tone, string> = {
  loss: 'text-red-600 dark:text-red-400',
  gain: 'text-green-600 dark:text-green-400',
  neutral: '',
};

const TONE_ICON = { loss: IconArrowDown, gain: IconArrowUp, neutral: IconMinus } as const;

export function LostBalancesKpi({ summary }: { summary: LostBalancesSummary }): React.ReactElement {
  const view = lostBalancesView(summary);
  return (
    <Card
      data-tone={view.tone}
      data-testid="profit-loss-lost-balances-card"
      className={cn('min-w-0', view.tone === 'loss' && 'border-red-300 bg-red-50 dark:border-red-900 dark:bg-red-950/40')}
    >
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <h3 className={cn('text-sm font-medium', view.tone === 'loss' ? TONE_TEXT.loss : 'text-muted-foreground')}>
          Saldos perdidos
        </h3>
        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <IconUserX className="size-5" />
        </div>
      </CardHeader>
      <CardContent>
        <div className={cn('text-3xl font-bold tabular-nums tracking-tight break-words', TONE_TEXT[view.tone])}>{view.amount}</div>
        <p className="mt-2 text-sm text-muted-foreground">Dados por perdidos menos recuperados</p>
      </CardContent>
    </Card>
  );
}

export function LostBalancesLine({ summary, storeId }: { summary: LostBalancesSummary; storeId?: string }): React.ReactElement {
  const view = lostBalancesView(summary);
  const Icon = TONE_ICON[view.tone];
  return (
    <div className="border-b py-2" data-testid="profit-loss-lost-balances">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 pl-4">
          <Icon className={cn('size-4 shrink-0', TONE_TEXT[view.tone] || 'text-muted-foreground')} />
          <span className="text-muted-foreground">{view.label}</span>
          <Link href={lostBalancesHref(storeId)} className="text-sm font-medium text-primary underline underline-offset-4">
            Ver saldos perdidos
          </Link>
        </div>
        <span className={cn('shrink-0 font-medium tabular-nums', TONE_TEXT[view.tone])} data-testid="profit-loss-lost-balances-amount">
          {view.amount}
        </span>
      </div>
      {view.detailed && (
        <ul className="mt-2 space-y-1 pl-10 text-sm" aria-label="Saldos perdidos del período">
          <li className="flex items-start justify-between gap-3">
            <span className="text-muted-foreground">Dados por perdidos</span>
            <span className="shrink-0 tabular-nums text-muted-foreground">{view.writtenOff}</span>
          </li>
          <li className="flex items-start justify-between gap-3">
            <span className="text-muted-foreground">Recuperados</span>
            <span className={cn('shrink-0 tabular-nums', summary.recovered > 0 ? TONE_TEXT.gain : 'text-muted-foreground')}>
              {view.recovered}
            </span>
          </li>
        </ul>
      )}
      <p className="mt-2 pl-10 text-xs text-muted-foreground">{view.note}</p>
    </div>
  );
}
