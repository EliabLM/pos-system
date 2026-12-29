import { price } from '../../products/format';
import type { Tone } from '../blocks';

export interface LostBalancesSummary {
  writtenOff: number;
  recovered: number;
  lostBalances: number;
}

export interface LostBalancesView {
  label: string;
  amount: string;
  writtenOff: string;
  recovered: string;
  tone: Tone;
  recoveredTone: Tone;
  detailed: boolean;
  note: string;
}

const signed = (value: number): string => {
  if (value < 0) return `− ${price.format(Math.abs(value))}`;
  if (value > 0) return `+ ${price.format(value)}`;
  return price.format(0);
};

export function lostBalancesView({ writtenOff, recovered, lostBalances }: LostBalancesSummary): LostBalancesView {
  const detailed = writtenOff !== 0 || recovered !== 0;
  return {
    label: lostBalances > 0 ? '(+) Saldos perdidos' : '(-) Saldos perdidos',
    amount: signed(lostBalances),
    writtenOff: signed(-writtenOff),
    recovered: signed(recovered),
    tone: lostBalances < 0 ? 'negative' : lostBalances > 0 ? 'positive' : 'neutral',
    recoveredTone: recovered > 0 ? 'positive' : 'neutral',
    detailed,
    note: detailed
      ? 'Lo dado por perdido en el período, menos lo recuperado.'
      : 'Nada dado por perdido ni recuperado en el período.',
  };
}
