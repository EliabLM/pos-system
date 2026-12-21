const STEPS = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];

export function niceScale(largest: number, sections: number) {
  if (largest <= 0) return { max: sections, step: 1 };
  const raw = largest / sections;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = (STEPS.find((candidate) => candidate * magnitude >= raw) ?? 10) * magnitude;
  return { max: step * sections, step };
}

export function chartScale(
  values: readonly number[],
  sections: number,
  format: (value: number) => string = shortMoney,
  top?: number,
) {
  const highest = Math.max(0, ...values);
  const lowest = Math.min(0, ...values);
  const { max, step } = top ? { max: top, step: top / sections } : niceScale(Math.max(highest, -lowest), sections);
  const below = Math.ceil(Math.abs(lowest) / step);
  return {
    max,
    lowest: 0 - step * below,
    below,
    labels: Array.from({ length: below + sections + 1 }, (_, index) => format(step * (index - below))),
  };
}

const oneDecimal = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 1 });

export function shortMoney(value: number): string {
  if (value < 0) return `-${shortMoney(-value)}`;
  if (value >= 1000000) return `$${oneDecimal.format(value / 1000000)} M`;
  if (value >= 1000) return `$${oneDecimal.format(value / 1000)} mil`;
  return value === 0 ? '0' : `$${oneDecimal.format(value)}`;
}

export const EDGE = 8;
export const BAR_GAP = 3;

export function groupedBars(groups: number, lines: number, plot: number) {
  const slot = (plot - EDGE * 2) / groups;
  const grouped = lines > 1;
  const barWidth = Math.max(grouped ? 4 : 8, Math.min(28, (slot * (grouped ? 0.76 : 0.6)) / Math.max(1, lines)));
  const groupWidth = barWidth * lines + BAR_GAP * (lines - 1);
  const between = grouped ? Math.max(4, slot - groupWidth) : Math.max(4, slot * 0.4);
  if (!grouped || EDGE * 2 + groups * (groupWidth + between) <= plot + 1) {
    return { slot, barWidth, groupWidth, between, scrolls: false };
  }
  const wide = 8 * lines + BAR_GAP * (lines - 1);
  return { slot: wide + 16, barWidth: 8, groupWidth: wide, between: 16, scrolls: true };
}
