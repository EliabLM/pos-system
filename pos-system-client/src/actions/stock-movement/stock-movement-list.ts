import { Prisma, PrismaClient, StockMovementType } from '@/generated/prisma/client';
import { stockMovementInclude } from './stock-movement.include';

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

export interface StockMovementRangeFilters {
  from: Date;
  to: Date;
  productId?: string;
  type?: StockMovementType;
}

/**
 * One page of an organization's movements between two instants. NOT a server
 * action: `getStockMovementsByDateRange` authorizes the actor and passes its
 * organization; receiving the client allows testing against real PostgreSQL.
 */
export const listStockMovementsByDateRange = (
  db: PrismaClient,
  organizationId: string,
  filters: StockMovementRangeFilters,
  page: { skip: number; take: number }
) =>
  db.stockMovement.findMany({
    where: {
      organizationId,
      createdAt: { gte: filters.from, lte: filters.to },
      ...(filters.productId && { productId: filters.productId }),
      ...(filters.type && { type: filters.type }),
    },
    include: stockMovementInclude,
    orderBy: [...STOCK_MOVEMENT_ORDER],
    ...page,
  });
