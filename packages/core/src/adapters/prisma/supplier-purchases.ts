import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { RuleError } from '../../domain/errors.js';
import { assertOwner } from '../../domain/owner-only.js';
import { decodeCursor, encodeCursor, InvalidCursorError, type Page, type PageRequest } from '../../domain/pagination.js';
import { SUPPLIER_NOT_FOUND_MESSAGE } from './suppliers.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function assertSupplier(db: Pick<PrismaClient, 'supplier'>, actor: Actor, id: string): Promise<void> {
  assertOwner(actor);
  const found = await db.supplier.findFirst({
    where: { id, organizationId: actor.organizationId, isDeleted: false },
    select: { id: true },
  });
  if (!found) throw new RuleError('NOT_FOUND', SUPPLIER_NOT_FOUND_MESSAGE);
}

const purchasesOf = (actor: Actor, supplierId: string) => ({
  supplierId,
  organizationId: actor.organizationId,
  isDeleted: false,
  kind: 'PURCHASE' as const,
});

const NEWEST_FIRST = [{ purchaseDate: 'desc' }, { id: 'desc' }] satisfies Prisma.PurchaseOrderByWithRelationInput[];

export async function getSupplierStatistics(
  db: Pick<PrismaClient, 'supplier' | 'purchase'>,
  actor: Actor,
  supplierId: string,
) {
  await assertSupplier(db, actor, supplierId);
  const where = { ...purchasesOf(actor, supplierId), status: { not: 'CANCELLED' as const } };

  const [totals, last] = await Promise.all([
    db.purchase.aggregate({ where, _count: { id: true }, _sum: { total: true }, _avg: { total: true } }),
    db.purchase.findFirst({ where, orderBy: { purchaseDate: 'desc' }, select: { purchaseDate: true } }),
  ]);

  return {
    totalPurchases: totals._count.id,
    totalSpent: Number(totals._sum.total ?? 0),
    averagePurchase: Number(totals._avg.total ?? 0),
    lastPurchaseDate: last?.purchaseDate ?? null,
  };
}

export async function findSupplierPurchases(
  db: Pick<PrismaClient, 'supplier' | 'purchase'>,
  actor: Actor,
  supplierId: string,
  { page, limit }: { page: number; limit: number },
) {
  await assertSupplier(db, actor, supplierId);
  const where = purchasesOf(actor, supplierId);
  const [total, purchases] = await Promise.all([
    db.purchase.count({ where }),
    db.purchase.findMany({
      where,
      include: {
        purchaseItems: {
          where: { isDeleted: false },
          include: { product: { select: { id: true, name: true, image: true } } },
        },
      },
      orderBy: NEWEST_FIRST,
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);
  return { total, purchases };
}

const summarySelect = {
  id: true,
  purchaseNumber: true,
  status: true,
  purchaseDate: true,
  total: true,
} satisfies Prisma.PurchaseSelect;

export type SupplierPurchase = Prisma.PurchaseGetPayload<{ select: typeof summarySelect }>;

export async function listSupplierPurchases(
  db: Pick<PrismaClient, 'supplier' | 'purchase'>,
  actor: Actor,
  supplierId: string,
  page: PageRequest,
): Promise<Page<SupplierPurchase>> {
  await assertSupplier(db, actor, supplierId);
  const where = purchasesOf(actor, supplierId);
  let after: string | undefined;
  if (page.cursor) {
    const [id = ''] = decodeCursor(page.cursor, 1);
    const anchor = UUID.test(id) ? await db.purchase.findFirst({ where: { ...where, id }, select: { id: true } }) : null;
    if (!anchor) throw new InvalidCursorError();
    after = anchor.id;
  }
  const rows = await db.purchase.findMany({
    where,
    select: summarySelect,
    orderBy: NEWEST_FIRST,
    take: page.limit + 1,
    ...(after ? { cursor: { id: after }, skip: 1 } : {}),
  });
  const data = rows.slice(0, page.limit);
  const last = data.at(-1);
  return { data, nextCursor: rows.length > page.limit && last ? encodeCursor([last.id]) : null };
}
