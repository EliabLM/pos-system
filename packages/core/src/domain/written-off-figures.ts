import type { WriteOffFigures } from './write-off-figures.js';

export type WrittenOffKind = 'SALE' | 'OPENING_BALANCE';

export interface WrittenOffSummary extends WriteOffFigures {
  count: number;
  salesCount: number;
  openingBalancesCount: number;
}

const cents = (amount: number) => Math.round(amount * 100);

export function writtenOffSummaryOf(rows: (WriteOffFigures & { kind: WrittenOffKind })[]): WrittenOffSummary {
  const lost = rows.reduce((sum, row) => sum + cents(row.lost), 0);
  const recovered = rows.reduce((sum, row) => sum + cents(row.recovered), 0);
  return {
    count: rows.length,
    salesCount: rows.filter((row) => row.kind === 'SALE').length,
    openingBalancesCount: rows.filter((row) => row.kind === 'OPENING_BALANCE').length,
    lost: lost / 100,
    recovered: recovered / 100,
    stillLost: (lost - recovered) / 100,
  };
}
