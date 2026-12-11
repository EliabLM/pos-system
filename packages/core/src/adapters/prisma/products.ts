import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { decodeCursor, InvalidCursorError, toPage, type Page, type PageRequest } from '../../domain/pagination.js';

/**
 * Reads of the product catalogue, shared by the web and the API (ADR 0002).
 * The rules live here once:
 * - only the actor's organization, never what was deleted (an OWNER may ask for it on the web);
 * - an ADMIN only sees active products (what it can sell) and never the cost;
 * - the search looks at name, description, SKU and barcode.
 *
 * They take the Prisma client of the entry (`prisma` of `@pos/core/db`), called
 * after `requireActor()` in the same async chain so the tenant reaches it (#26).
 */
type ProductDb = Pick<PrismaClient, 'product'>;

/** `active` by default: nobody picks a product that was taken off sale. */
export type ProductStatus = 'active' | 'inactive' | 'all';

export interface ProductFilters {
  status?: ProductStatus | undefined;
  search?: string | undefined;
  categoryId?: string | undefined;
  brandId?: string | undefined;
  /** Stock at its minimum or below. */
  lowStock?: boolean | undefined;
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

/**
 * Product as an ADMIN reads it for selling: no cost, no purchase or stock
 * history and no organization. Explicit `select`, so a new column of `Product`
 * is not exposed until it is added here.
 */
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

/** Everything about a product, for its OWNER. */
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

/**
 * The whole catalogue, newest first, as the product list of the web shows it:
 * full detail for an OWNER, `adminProductSelect` for an ADMIN.
 */
export async function findProducts(
  db: ProductDb,
  actor: Actor,
  filters: ProductFilters,
  options: { includeDeleted?: boolean } = {},
): Promise<unknown[]> {
  const where = productWhere(db, actor, filters, options);
  const orderBy = { createdAt: 'desc' } as const;
  return isOwner(actor)
    ? db.product.findMany({ where, include: productInclude, orderBy })
    : db.product.findMany({ where, select: adminProductSelect, orderBy });
}

/** A product of a list. `costPrice` only exists for an OWNER. */
export interface ProductListItem {
  id: string;
  name: string;
  sku: string | null;
  barcode: string | null;
  /** As stored: a path of the web (`/api/images/…`). */
  image: string | null;
  salePrice: number;
  costPrice?: number;
  currentStock: number;
  minStock: number;
  isActive: boolean;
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
} satisfies Prisma.ProductSelect;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Products after the cursor's `[name, id]`: the list is ordered by name, then id. */
function afterCursor(cursor: string | undefined): Prisma.ProductWhereInput {
  if (!cursor) return {};
  const [name = '', id = ''] = decodeCursor(cursor, 2);
  if (!UUID.test(id)) throw new InvalidCursorError();
  return { OR: [{ name: { gt: name } }, { name, id: { gt: id } }] };
}

/** One page of the catalogue, by name. */
export async function listProducts(
  db: ProductDb,
  actor: Actor,
  filters: ProductFilters,
  page: PageRequest,
): Promise<Page<ProductListItem>> {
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
    ({ salePrice, costPrice, ...row }) => ({
      ...row,
      salePrice: Number(salePrice),
      ...(owner && costPrice !== undefined ? { costPrice: Number(costPrice) } : {}),
    }),
  );
}

/** The product of one organization the actor may read: an ADMIN only reads active ones. */
function oneProductWhere(db: ProductDb, actor: Actor, id: string): Prisma.ProductWhereInput {
  return { ...productWhere(db, actor, { status: 'all' }), id };
}

/**
 * One product with everything the web detail shows: full for an OWNER,
 * `adminProductSelect` for an ADMIN. `null` if it is not in the actor's
 * organization (or not readable by the role).
 */
export async function findProduct(db: ProductDb, actor: Actor, id: string): Promise<unknown> {
  const where = oneProductWhere(db, actor, id);
  return isOwner(actor)
    ? db.product.findFirst({ where, include: productInclude })
    : db.product.findFirst({ where, select: adminProductSelect });
}

/** The detail of a product for the API: the list item plus what describes it. `costPrice` only exists for an OWNER. */
export interface ProductDetail extends ProductListItem {
  description: string | null;
  category: { id: string; name: string } | null;
  brand: { id: string; name: string } | null;
  unitMeasure: { id: string; name: string; abbreviation: string } | null;
  /** Attributes of some business types: liquor stores. */
  alcoholGrade: number | null;
  volume: number | null;
  /** Attributes of some business types: footwear. */
  size: string | null;
  color: string | null;
  model: string | null;
}

const detailSelect = {
  ...listSelect,
  description: true,
  alcoholGrade: true,
  volume: true,
  size: true,
  color: true,
  model: true,
  category: { select: { id: true, name: true } },
  brand: { select: { id: true, name: true } },
  unitMeasure: { select: { id: true, name: true, abbreviation: true } },
} satisfies Prisma.ProductSelect;

/** A product by id, or `null` when the actor's organization has no such readable product. */
export async function getProductDetail(db: ProductDb, actor: Actor, id: string): Promise<ProductDetail | null> {
  const owner = isOwner(actor);
  const row = await db.product.findFirst({
    where: oneProductWhere(db, actor, id),
    select: { ...detailSelect, costPrice: owner },
  });
  if (!row) return null;
  const { salePrice, costPrice, ...rest } = row;
  return {
    ...rest,
    salePrice: Number(salePrice),
    ...(owner && costPrice !== undefined ? { costPrice: Number(costPrice) } : {}),
  };
}
