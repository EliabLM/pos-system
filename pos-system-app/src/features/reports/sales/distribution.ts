import type { SeriesColor } from '@/ui/theme';
import type { BarRow } from '../blocks';
import { percent, sumOf } from '../format';

interface Share {
  key: string;
  label: string;
  percentage: number;
}

export const COLORS: readonly SeriesColor[] = ['green', 'blue', 'orange', 'purple', 'pink'];

const barOf = ({ key, label, percentage }: Share, color: SeriesColor): BarRow => ({
  key,
  label,
  size: percentage,
  value: percent(percentage),
  color,
});

export function distributionBars(shares: readonly Share[], othersLabel: (hidden: number) => string): BarRow[] {
  const top = shares.length > COLORS.length + 1 ? shares.slice(0, COLORS.length) : shares;
  const others = shares.slice(top.length);
  const bars = top.map((share, index) => barOf(share, COLORS[index] ?? 'gray'));
  if (others.length === 0) return bars;
  const rest = { key: 'others', label: othersLabel(others.length), percentage: sumOf(others, (share) => share.percentage) };
  return [...bars, barOf(rest, 'gray')];
}
