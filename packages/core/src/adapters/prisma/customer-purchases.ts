import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { RuleError } from '../../domain/errors.js';
import { assertOwner } from '../../domain/owner-only.js';
import type { Page, PageRequest } from '../../domain/pagination.js';
import { CUSTOMER_NOT_FOUND_MESSAGE } from './customers.js';
import { activeWriteOff, isOverdue, salesAfterCursor } from './sale-queries.js';

async function assertCustomer(db: Pick<PrismaClient, 'customer'>, actor: Actor, id: string): Promise<void> {
  assertOwner(actor);
  const found = await db.customer.findFirst({
    where: { id, organizationId: actor.organizationId, isDeleted: false },
    select: { id: true },
  });
  if (!found) throw new RuleError('NOT_FOUND', CUSTOMER_NOT_FOUND_MESSAGE);
}

const salesOf = (actor: Actor, customerId: string) => ({
  customerId,
  organizationId: actor.organizationId,
  isDeleted: false,
});

const NEWEST_FIRST = [{ saleDate: 'desc' }, { id: 'desc' }] satisfies Prisma.SaleOrderByWithRelationInput[];

export async function getCustomerStatistics(
  db: Pick<PrismaClient, 'customer' | 'sale' | 'saleItem' | 'product'>,
  actor: Actor,
  customerId: string,
) {
  await assertCustomer(db, actor, customerId);
  const where = { ...salesOf(actor, customerId), status: { not: 'CANCELLED' as const } };

  const [totals, last, favorites] = await Promise.all([
    db.sale.aggregate({ where, _count: { id: true }, _sum: { total: true }, _avg: { total: true } }),
    db.sale.findFirst({ where, orderBy: { saleDate: 'desc' }, select: { saleDate: true } }),
    db.saleItem.groupBy({
      by: ['productId'],
      where: { sale: where, isDeleted: false },
      _sum: { quantity: true, subtotal: true },
      orderBy: { _sum: { quantity: 'desc' } },
      take: 5,
    }),
  ]);
  const products = await db.product.findMany({
    where: { id: { in: favorites.map((item) => item.productId) }, organizationId: actor.organizationId },
    select: { id: true, name: true },
  });
  const names = new Map(products.map((product) => [product.id, product.name]));

  return {
    totalPurchases: totals._count.id,
    totalSpent: Number(totals._sum.total ?? 0),
    averagePurchase: Number(totals._avg.total ?? 0),
    lastPurchaseDate: last?.saleDate ?? null,
    favoriteProducts: favorites.map((item) => ({
      productId: item.productId,
      productName: names.get(item.productId) || 'Producto desconocido',
      totalQuantity: item._sum.quantity || 0,
      totalSpent: Number(item._sum.subtotal ?? 0),
    })),
  };
}

export async function findCustomerPurchases(
  db: Pick<PrismaClient, 'customer' | 'sale'>,
  actor: Actor,
  customerId: string,
  { page, limit }: { page: number; limit: number },
) {
  await assertCustomer(db, actor, customerId);
  const where = salesOf(actor, customerId);
  const [total, sales] = await Promise.all([
    db.sale.count({ where }),
    db.sale.findMany({
      where,
      include: {
        store: { select: { id: true, name: true } },
        saleItems: {
          where: { isDeleted: false },
          omit: { unitCost: true },
          include: { product: { select: { id: true, name: true, image: true } } },
        },
        salePayments: {
          where: { isDeleted: false },
          include: { paymentMethod: { select: { id: true, name: true, type: true } } },
        },
        writeOffs: activeWriteOff,
      },
      orderBy: NEWEST_FIRST,
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);
  return { total, sales: sales.map((sale) => ({ ...sale, overdue: isOverdue(sale) })) };
}

const summarySelect = {
  id: true,
  saleNumber: true,
  status: true,
  saleDate: true,
  dueDate: true,
  total: true,
  writeOffs: activeWriteOff,
} satisfies Prisma.SaleSelect;

export type CustomerPurchase = Prisma.SaleGetPayload<{ select: typeof summarySelect }> & { overdue: boolean };

export async function listCustomerPurchases(
  db: Pick<PrismaClient, 'customer' | 'sale'>,
  actor: Actor,
  customerId: string,
  page: PageRequest,
): Promise<Page<CustomerPurchase>> {
  await assertCustomer(db, actor, customerId);
  const where = salesOf(actor, customerId);
  const { data, nextCursor } = await salesAfterCursor(db, where, page, (paging) =>
    db.sale.findMany({ where, select: summarySelect, ...paging }),
  );
  return { data: data.map((sale) => ({ ...sale, overdue: isOverdue(sale) })), nextCursor };
}
