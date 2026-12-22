import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { lossPerUnit } from '../../domain/below-cost.js';
import { assertOwner } from '../../domain/owner-only.js';
import { decodeCursor, InvalidCursorError, toPage, type Page, type PageRequest } from '../../domain/pagination.js';

type ProductDb = Pick<PrismaClient, 'product'>;

export type ProductStatus = 'active' | 'inactive' | 'all';

export interface ProductFilters {
  status?: ProductStatus | undefined;
  search?: string | undefined;
  categoryId?: string | undefined;
  brandId?: string | undefined;
  lowStock?: boolean | undefined;
  belowCost?: boolean | undefined;
}

const isOwner = (actor: Actor) => actor.role === 'OWNER';

const ACTIVE: Record<ProductStatus, boolean | undefined> = { active: true, inactive: false, all: undefined };

function productWhere(
  db: ProductDb,
  actor: Actor,
  filters: ProductFilters,
  { includeDeleted = false }: { includeDeleted?: boolean } = {},
): Prisma.ProductWhereInput {
  const owner = isOwner(actor);
  const where: Prisma.ProductWhereInput = {
    organizationId: actor.organizationId,
    isDeleted: owner && includeDeleted ? undefined : false,
    isActive: owner ? ACTIVE[filters.status ?? 'active'] : true,
  };
  if (filters.categoryId) where.categoryId = filters.categoryId;
  if (filters.brandId) where.brandId = filters.brandId;
  if (filters.lowStock) where.currentStock = { lte: db.product.fields.minStock };
  const search = filters.search?.trim();
  if (search) {
    where.OR = (['name', 'description', 'barcode', 'sku'] as const).map((field) => ({
      [field]: { contains: search, mode: 'insensitive' as const },
    }));
  }
  return where;
}

export const adminProductSelect = {
  id: true,
  organizationId: true,
  name: true,
  description: true,
  image: true,
  barcode: true,
  sku: true,
  categoryId: true,
  brandId: true,
  unitMeasureId: true,
  salePrice: true,
  minStock: true,
  currentStock: true,
  alcoholGrade: true,
  volume: true,
  size: true,
  color: true,
  model: true,
  isActive: true,
  isDeleted: true,
  createdAt: true,
  updatedAt: true,
  brand: true,
  category: true,
  unitMeasure: true,
} satisfies Prisma.ProductSelect;

export type AdminProduct = Prisma.ProductGetPayload<{ select: typeof adminProductSelect }>;

export const productInclude: Prisma.ProductInclude = {
  organization: true,
  brand: true,
  category: true,
  unitMeasure: true,
  saleItems: { take: 5, orderBy: { createdAt: 'desc' } },
  purchaseItems: { take: 5, orderBy: { createdAt: 'desc' } },
  stockMovements: { take: 5, orderBy: { createdAt: 'desc' } },
  _count: { select: { saleItems: true, purchaseItems: true, stockMovements: true } },
};

export interface BelowCostProduct {
  id: string;
  name: string;
  costPrice: number;
  salePrice: number;
  lossPerUnit: number;
}

type LossKey = Pick<BelowCostProduct, 'lossPerUnit' | 'name' | 'id'>;

const byLoss = (a: LossKey, b: LossKey) =>
  b.lossPerUnit - a.lossPerUnit || a.name.localeCompare(b.name, 'es') || a.id.localeCompare(b.id);

export async function findBelowCostProducts(
  db: ProductDb,
  actor: Actor,
  filters: ProductFilters = {},
  options: { includeDeleted?: boolean; ids?: readonly string[] } = {},
): Promise<BelowCostProduct[]> {
  assertOwner(actor);
  const rows = await db.product.findMany({
    where: {
      AND: [
        productWhere(db, actor, filters, options),
        options.ids ? { id: { in: [...options.ids] } } : {},
        { isActive: true, costPrice: { gt: 0 }, salePrice: { lt: db.product.fields.costPrice } },
      ],
    },
    select: { id: true, name: true, isActive: true, costPrice: true, salePrice: true },
  });
  return rows
    .flatMap(({ isActive, costPrice, salePrice, ...row }) => {
      const loss = lossPerUnit({ isActive, costPrice, salePrice });
      return loss === null
        ? []
        : [{ ...row, costPrice: Number(costPrice), salePrice: Number(salePrice), lossPerUnit: loss }];
    })
    .sort(byLoss);
}

function inOrderOf<Row extends { id: string }>(ordered: readonly { id: string }[], rows: Row[]): Row[] {
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ordered.flatMap(({ id }) => byId.get(id) ?? []);
}

export async function findProducts(
  db: ProductDb,
  actor: Actor,
  filters: ProductFilters,
  options: { includeDeleted?: boolean } = {},
): Promise<unknown[]> {
  const where = productWhere(db, actor, filters, options);
  const orderBy = { createdAt: 'desc' } as const;
  if (filters.belowCost) {
    const ordered = await findBelowCostProducts(db, actor, filters, options);
    const rows = await db.product.findMany({
      where: { ...where, id: { in: ordered.map(({ id }) => id) } },
      include: productInclude,
    });
    return inOrderOf(ordered, rows);
  }
  return isOwner(actor)
    ? db.product.findMany({ where, include: productInclude, orderBy })
    : db.product.findMany({ where, select: adminProductSelect, orderBy });
}

export interface ProductListItem {
  id: string;
  name: string;
  sku: string | null;
  barcode: string | null;
  image: string | null;
  salePrice: number;
  costPrice?: number;
  currentStock: number;
  minStock: number;
  isActive: boolean;
  lossPerUnit?: number | null;
  description: string | null;
  categoryId: string | null;
  brandId: string | null;
  unitMeasureId: string | null;
  category: { id: string; name: string } | null;
  brand: { id: string; name: string } | null;
  unitMeasure: { id: string; name: string; abbreviation: string } | null;
  alcoholGrade: number | null;
  volume: number | null;
  size: string | null;
  color: string | null;
  model: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const listSelect = {
  id: true,
  name: true,
  sku: true,
  barcode: true,
  image: true,
  salePrice: true,
  currentStock: true,
  minStock: true,
  isActive: true,
  description: true,
  categoryId: true,
  brandId: true,
  unitMeasureId: true,
  alcoholGrade: true,
  volume: true,
  size: true,
  color: true,
  model: true,
  createdAt: true,
  updatedAt: true,
  category: { select: { id: true, name: true } },
  brand: { select: { id: true, name: true } },
  unitMeasure: { select: { id: true, name: true, abbreviation: true } },
} satisfies Prisma.ProductSelect;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function afterCursor(cursor: string | undefined): Prisma.ProductWhereInput {
  if (!cursor) return {};
  const [name = '', id = ''] = decodeCursor(cursor, 2);
  if (!UUID.test(id)) throw new InvalidCursorError();
  return { OR: [{ name: { gt: name } }, { name, id: { gt: id } }] };
}

function priced<Row extends { isActive: boolean; salePrice: Prisma.Decimal; costPrice?: Prisma.Decimal }>(
  owner: boolean,
  { salePrice, costPrice, ...row }: Row,
) {
  return {
    ...row,
    salePrice: Number(salePrice),
    ...(owner && costPrice !== undefined
      ? { costPrice: Number(costPrice), lossPerUnit: lossPerUnit({ isActive: row.isActive, costPrice, salePrice }) }
      : {}),
  };
}

async function listBelowCost(
  db: ProductDb,
  actor: Actor,
  filters: ProductFilters,
  page: PageRequest,
): Promise<Page<ProductListItem>> {
  const after = lossCursor(page.cursor);
  const ordered = (await findBelowCostProducts(db, actor, filters))
    .filter((row) => !after || byLoss(row, after) > 0)
    .slice(0, page.limit + 1);
  const rows = await db.product.findMany({
    where: { organizationId: actor.organizationId, id: { in: ordered.map(({ id }) => id) } },
    select: { ...listSelect, costPrice: true },
  });
  return toPage(
    inOrderOf(ordered, rows).map((row) => priced(true, row)),
    page,
    (row) => [String(row.lossPerUnit), row.name, row.id],
    (row) => row,
  );
}

function lossCursor(cursor: string | undefined): LossKey | null {
  if (!cursor) return null;
  const [loss = '', name = '', id = ''] = decodeCursor(cursor, 3);
  if (!Number.isFinite(Number(loss)) || !UUID.test(id)) throw new InvalidCursorError();
  return { lossPerUnit: Number(loss), name, id };
}

export async function listProducts(
  db: ProductDb,
  actor: Actor,
  filters: ProductFilters,
  page: PageRequest,
): Promise<Page<ProductListItem>> {
  if (filters.belowCost) return listBelowCost(db, actor, filters, page);
  const owner = isOwner(actor);
  const rows = await db.product.findMany({
    where: { AND: [productWhere(db, actor, filters), afterCursor(page.cursor)] },
    select: { ...listSelect, costPrice: owner },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
    take: page.limit + 1,
  });
  return toPage(
    rows,
    page,
    (row) => [row.name, row.id],
    (row) => priced(owner, row),
  );
}

function oneProductWhere(db: ProductDb, actor: Actor, id: string): Prisma.ProductWhereInput {
  return { ...productWhere(db, actor, { status: 'all' }), id };
}

export async function findProduct(db: ProductDb, actor: Actor, id: string): Promise<unknown> {
  const where = oneProductWhere(db, actor, id);
  return isOwner(actor)
    ? db.product.findFirst({ where, include: productInclude })
    : db.product.findFirst({ where, select: adminProductSelect });
}

export type ProductDetail = ProductListItem;

export async function getProductDetail(db: ProductDb, actor: Actor, id: string): Promise<ProductDetail | null> {
  const owner = isOwner(actor);
  const row = await db.product.findFirst({
    where: oneProductWhere(db, actor, id),
    select: { ...listSelect, costPrice: owner },
  });
  if (!row) return null;
  return priced(owner, row);
}
