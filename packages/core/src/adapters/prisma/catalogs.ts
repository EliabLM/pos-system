import type { PaymentType } from '../../generated/prisma/enums.js';
import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import { ActorError, type Actor } from '../../domain/actor.js';
import { decodeCursor, InvalidCursorError, toPage, type Page, type PageRequest } from '../../domain/pagination.js';

/**
 * Reads of the catalogues a sale needs (payment methods, sellers, stores, cajas,
 * the categories and brands that filter the products, and the unit measures),
 * shared by the web and the API (ADR 0002). The rules live here once:
 * - only the actor's organization, never what was deleted;
 * - an ADMIN only sees what is active (what it can sell with); the OWNER picks
 *   the status;
 * - an ADMIN only sees its own store and the cajas of that store (none without one).
 *
 * They take the Prisma client of the entry, called after `requireActor()` in
 * the same async chain so the tenant reaches it (#26). Lists are ordered by
 * name, then id, and paginate by cursor.
 */
type CatalogDb = Pick<
  PrismaClient,
  'paymentMethod' | 'seller' | 'store' | 'cashRegister' | 'category' | 'brand' | 'unitMeasure'
>;

/** `active` by default: nobody picks what was taken off. */
export type CatalogStatus = 'active' | 'inactive' | 'all';

export interface CatalogFilters {
  status?: CatalogStatus | undefined;
  /** Part of the name, any case. */
  search?: string | undefined;
}

const ACTIVE: Record<CatalogStatus, boolean | undefined> = { active: true, inactive: false, all: undefined };

const isOwner = (actor: Actor) => actor.role === 'OWNER';

/** What every catalogue shares: organization, not deleted, status and name. */
function baseWhere(actor: Actor, { status = 'active', search }: CatalogFilters) {
  const term = search?.trim();
  return {
    organizationId: actor.organizationId,
    isDeleted: false,
    isActive: isOwner(actor) ? ACTIVE[status] : true,
    ...(term ? { name: { contains: term, mode: 'insensitive' as const } } : {}),
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Rows after the cursor's `[name, id]`. */
function afterCursor(cursor: string | undefined) {
  if (!cursor) return {};
  const [name = '', id = ''] = decodeCursor(cursor, 2);
  if (!UUID.test(id)) throw new InvalidCursorError();
  return { OR: [{ name: { gt: name } }, { name, id: { gt: id } }] };
}

const byName = [{ name: 'asc' }, { id: 'asc' }] as const;

const nameKey = (row: { name: string; id: string }) => [row.name, row.id];

// Payment methods

export interface PaymentMethodListItem {
  id: string;
  name: string;
  type: PaymentType;
  isActive: boolean;
}

const paymentMethodSelect = { id: true, name: true, type: true, isActive: true } satisfies Prisma.PaymentMethodSelect;

/** Every payment method the actor may use, newest first, as the web shows them. */
export function findPaymentMethods(db: CatalogDb, actor: Actor, filters: Pick<CatalogFilters, 'status'> = {}) {
  return db.paymentMethod.findMany({ where: baseWhere(actor, filters), orderBy: { createdAt: 'desc' } });
}

export async function listPaymentMethods(
  db: CatalogDb,
  actor: Actor,
  filters: CatalogFilters,
  page: PageRequest,
): Promise<Page<PaymentMethodListItem>> {
  const rows = await db.paymentMethod.findMany({
    where: { AND: [baseWhere(actor, filters), afterCursor(page.cursor)] },
    select: paymentMethodSelect,
    orderBy: [...byName],
    take: page.limit + 1,
  });
  return toPage(rows, page, nameKey, (row) => row);
}

// Sellers

export interface SellerListItem {
  id: string;
  name: string;
  isActive: boolean;
}

const sellerSelect = { id: true, name: true, isActive: true } satisfies Prisma.SellerSelect;

/** The active sellers, by name: the selector of the sale (any role). */
export function findActiveSellers(db: CatalogDb, actor: Actor) {
  return db.seller.findMany({
    where: { organizationId: actor.organizationId, isActive: true, isDeleted: false, ...ofLiveAccount() },
    orderBy: { name: 'asc' },
  });
}

/**
 * #90: the seller of a removed account is not listed. The row stays (its sales
 * keep it) and comes back when the membership is restored.
 */
const ofLiveAccount = (): Prisma.SellerWhereInput => ({ OR: [{ userId: null }, { user: { isDeleted: false } }] });

/** The web's management screen, only for the OWNER: inactive sellers too, by page number. */
export async function findSellers(
  db: CatalogDb,
  actor: Actor,
  filters: { search?: string | undefined; isActive?: boolean | undefined },
  { page, limit }: { page: number; limit: number },
) {
  if (!isOwner(actor)) throw new ActorError('FORBIDDEN');
  const where: Prisma.SellerWhereInput = {
    organizationId: actor.organizationId,
    isDeleted: false,
    ...ofLiveAccount(),
    ...(filters.isActive !== undefined ? { isActive: filters.isActive } : {}),
    ...(filters.search ? { name: { contains: filters.search, mode: 'insensitive' } } : {}),
  };
  const [total, sellers] = await Promise.all([
    db.seller.count({ where }),
    db.seller.findMany({ where, orderBy: { name: 'asc' }, skip: (page - 1) * limit, take: limit }),
  ]);
  return { sellers, total };
}

export async function listSellers(
  db: CatalogDb,
  actor: Actor,
  filters: CatalogFilters,
  page: PageRequest,
): Promise<Page<SellerListItem>> {
  const rows = await db.seller.findMany({
    where: { AND: [baseWhere(actor, filters), ofLiveAccount(), afterCursor(page.cursor)] },
    select: sellerSelect,
    orderBy: [...byName],
    take: page.limit + 1,
  });
  return toPage(rows, page, nameKey, (row) => row);
}

// Categories and brands: what the product list is filtered by

export interface TaxonomyListItem {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
}

const taxonomySelect = {
  id: true,
  name: true,
  description: true,
  isActive: true,
} satisfies Prisma.CategorySelect & Prisma.BrandSelect;

const withProductCount = { _count: { select: { products: true } } } as const;

/**
 * Categories and brands as the web reads them: any member, active or not (the
 * ADMIN too), with the number of products of each, newest first.
 */
export function findCategories(db: CatalogDb, actor: Actor, filters: Pick<CatalogFilters, 'status'> = {}) {
  const { status = 'all' } = filters;
  return db.category.findMany({
    where: { organizationId: actor.organizationId, isDeleted: false, isActive: ACTIVE[status] },
    include: withProductCount,
    orderBy: { createdAt: 'desc' },
  });
}

export function findBrands(db: CatalogDb, actor: Actor, filters: Pick<CatalogFilters, 'status'> = {}) {
  const { status = 'all' } = filters;
  return db.brand.findMany({
    where: { organizationId: actor.organizationId, isDeleted: false, isActive: ACTIVE[status] },
    include: withProductCount,
    orderBy: { createdAt: 'desc' },
  });
}

export async function listCategories(
  db: CatalogDb,
  actor: Actor,
  filters: CatalogFilters,
  page: PageRequest,
): Promise<Page<TaxonomyListItem>> {
  const rows = await db.category.findMany({
    where: { AND: [baseWhere(actor, filters), afterCursor(page.cursor)] },
    select: taxonomySelect,
    orderBy: [...byName],
    take: page.limit + 1,
  });
  return toPage(rows, page, nameKey, (row) => row);
}

export async function listBrands(
  db: CatalogDb,
  actor: Actor,
  filters: CatalogFilters,
  page: PageRequest,
): Promise<Page<TaxonomyListItem>> {
  const rows = await db.brand.findMany({
    where: { AND: [baseWhere(actor, filters), afterCursor(page.cursor)] },
    select: taxonomySelect,
    orderBy: [...byName],
    take: page.limit + 1,
  });
  return toPage(rows, page, nameKey, (row) => row);
}

// Unit measures

export interface UnitMeasureListItem {
  id: string;
  name: string;
  abbreviation: string;
  isActive: boolean;
}

const unitMeasureSelect = {
  id: true,
  name: true,
  abbreviation: true,
  isActive: true,
} satisfies Prisma.UnitMeasureSelect;

/** Unit measures as the web reads them: any member, active or not, by name, with how much each is used. */
export function findUnitMeasures(db: CatalogDb, actor: Actor, filters: Pick<CatalogFilters, 'status'> = {}) {
  const { status = 'all' } = filters;
  return db.unitMeasure.findMany({
    where: { organizationId: actor.organizationId, isDeleted: false, isActive: ACTIVE[status] },
    include: { _count: { select: { products: true, saleItems: true } } },
    orderBy: { name: 'asc' },
  });
}

export async function listUnitMeasures(
  db: CatalogDb,
  actor: Actor,
  filters: CatalogFilters,
  page: PageRequest,
): Promise<Page<UnitMeasureListItem>> {
  const rows = await db.unitMeasure.findMany({
    where: { AND: [baseWhere(actor, filters), afterCursor(page.cursor)] },
    select: unitMeasureSelect,
    orderBy: [...byName],
    take: page.limit + 1,
  });
  return toPage(rows, page, nameKey, (row) => row);
}

// Stores

export interface StoreListItem {
  id: string;
  name: string;
  address: string;
  city: string | null;
  department: string | null;
  phone: string | null;
  isActive: boolean;
}

const storeSelect = {
  id: true,
  name: true,
  address: true,
  city: true,
  department: true,
  phone: true,
  isActive: true,
} satisfies Prisma.StoreSelect;

const emptyPage = <Item>(): Page<Item> => ({ data: [], nextCursor: null });

/** The stores of the actor: all of the organization for the OWNER, only its own for an ADMIN. */
export async function listStores(
  db: CatalogDb,
  actor: Actor,
  filters: CatalogFilters,
  page: PageRequest,
): Promise<Page<StoreListItem>> {
  if (!isOwner(actor) && !actor.storeId) return emptyPage();
  const rows = await db.store.findMany({
    where: {
      AND: [baseWhere(actor, filters), afterCursor(page.cursor), isOwner(actor) ? {} : { id: actor.storeId ?? '' }],
    },
    select: storeSelect,
    orderBy: [...byName],
    take: page.limit + 1,
  });
  return toPage(rows, page, nameKey, (row) => row);
}

// Cajas

export interface CashRegisterListItem {
  id: string;
  name: string;
  storeId: string;
  storeName: string;
  isActive: boolean;
}

const cashRegisterSelect = {
  id: true,
  name: true,
  storeId: true,
  isActive: true,
  store: { select: { name: true } },
} satisfies Prisma.CashRegisterSelect;

/**
 * The cajas of the actor: all of the organization for the OWNER (optionally of
 * one store), only those of its own store for an ADMIN, whatever it asks.
 */
export async function listCashRegisters(
  db: CatalogDb,
  actor: Actor,
  filters: CatalogFilters & { storeId?: string | undefined },
  page: PageRequest,
): Promise<Page<CashRegisterListItem>> {
  if (!isOwner(actor) && !actor.storeId) return emptyPage();
  const storeId = isOwner(actor) ? filters.storeId : (actor.storeId ?? undefined);
  const { isActive, ...where } = baseWhere(actor, filters);
  // A caja is only active while its store is: nobody picks one of a store that was taken off.
  // The cajas of a store that was deleted are gone with it.
  const status: Prisma.CashRegisterWhereInput =
    isActive === true
      ? { isActive: true, store: { isDeleted: false, isActive: true } }
      : isActive === false
        ? { store: { isDeleted: false }, OR: [{ isActive: false }, { store: { isActive: false } }] }
        : { store: { isDeleted: false } };
  const rows = await db.cashRegister.findMany({
    where: { AND: [where, status, afterCursor(page.cursor), storeId ? { storeId } : {}] },
    select: cashRegisterSelect,
    orderBy: [...byName],
    take: page.limit + 1,
  });
  return toPage(rows, page, nameKey, ({ store, ...row }) => ({ ...row, storeName: store.name }));
}
