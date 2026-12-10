import { Prisma } from '@pos/core/prisma/client';

/**
 * Order of every stock movement list: newest first, and `id` as tie-breaker.
 * Several movements share `created_at` (one sale writes all of its lines in
 * one insert), and without a unique last key `skip`/`take` could repeat or
 * skip rows between pages.
 */
export const STOCK_MOVEMENT_ORDER = [
  { createdAt: 'desc' },
  { id: 'desc' },
] as const satisfies Prisma.StockMovementOrderByWithRelationInput[];
