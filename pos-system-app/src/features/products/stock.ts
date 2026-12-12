import type { Product } from '@pos/dto-types';

export type StockLevel = 'ok' | 'low' | 'out';

export function stockLevel({ currentStock, minStock }: Pick<Product, 'currentStock' | 'minStock'>): StockLevel {
  if (currentStock <= 0) return 'out';
  if (currentStock <= minStock) return 'low';
  return 'ok';
}

export const STOCK_LABELS: Record<Exclude<StockLevel, 'ok'>, string> = { low: 'Stock bajo', out: 'Agotado' };
