import type { PaymentType } from '../../generated/prisma/enums.js';
import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import { ActorError, type Actor } from '../../domain/actor.js';
import { RuleError } from '../../domain/errors.js';
import { decodeCursor, InvalidCursorError, toPage, type Page, type PageRequest } from '../../domain/pagination.js';

type CatalogDb = Pick<
  PrismaClient,
  'paymentMethod' | 'seller' | 'store' | 'cashRegister' | 'category' | 'brand' | 'unitMeasure'
>;

export type CatalogStatus = 'active' | 'inactive' | 'all';

export interface CatalogFilters {
  status?: CatalogStatus | undefined;
  search?: string | undefined;
}

const ACTIVE: Record<CatalogStatus, boolean | undefined> = { active: true, inactive: false, all: undefined };

const isOwner = (actor: Actor) => actor.role === 'OWNER';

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

function afterCursor(cursor: string | undefined) {
  if (!cursor) return {};
  const [name = '', id = ''] = decodeCursor(cursor, 2);
  if (!UUID.test(id)) throw new InvalidCursorError();
  return { OR: [{ name: { gt: name } }, { name, id: { gt: id } }] };
}

const byName = [{ name: 'asc' }, { id: 'asc' }] as const;

const nameKey = (row: { name: string; id: string }) => [row.name, row.id];

export interface PaymentMethodListItem {
  id: string;
  name: string;
  type: PaymentType;
  isActive: boolean;
}

const paymentMethodSelect = { id: true, name: true, type: true, isActive: true } satisfies Prisma.PaymentMethodSelect;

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

export interface SellerListItem {
  id: string;
  name: string;
  isActive: boolean;
  hasAccount: boolean;
}

const sellerSelect = { id: true, name: true, isActive: true, userId: true } satisfies Prisma.SellerSelect;

export function findActiveSellers(db: CatalogDb, actor: Actor) {
  return db.seller.findMany({
    where: { organizationId: actor.organizationId, isActive: true, isDeleted: false, ...ofLiveAccount() },
    orderBy: { name: 'asc' },
  });
}

export const OWN_SELLER_MISSING_MESSAGE = 'Tu usuario no tiene un vendedor propio. Pide al propietario que lo cree';

export async function findOwnSeller(db: CatalogDb, actor: Actor): Promise<SellerListItem> {
  const seller = await db.seller.findFirst({
    where: { organizationId: actor.organizationId, userId: actor.userId, isActive: true, isDeleted: false },
    select: sellerSelect,
  });
  if (!seller) throw new RuleError('NOT_FOUND', OWN_SELLER_MISSING_MESSAGE);
  const { userId, ...rest } = seller;
  return { ...rest, hasAccount: userId !== null };
}

const ofLiveAccount = (): Prisma.SellerWhereInput => ({ OR: [{ userId: null }, { user: { isDeleted: false } }] });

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
  return toPage(rows, page, nameKey, ({ userId, ...row }) => ({ ...row, hasAccount: userId !== null }));
}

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

export interface UnitMeasureListItem {
  id: string;
  name: string;
  abbreviation: string;
  isActive: boolean;
  productCount: number;
}

const unitMeasureSelect = {
  id: true,
  name: true,
  abbreviation: true,
  isActive: true,
  _count: { select: { products: { where: { isDeleted: false } } } },
} satisfies Prisma.UnitMeasureSelect;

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
  return toPage(rows, page, nameKey, ({ _count, ...row }) => ({ ...row, productCount: _count.products }));
}

export interface StoreListItem {
  id: string;
  name: string;
  address: string;
  city: string | null;
  department: string | null;
  phone: string | null;
  isActive: boolean;
  description: string | null;
  saleNumberPrefix: string;
  lastSaleNumber: number;
}

const storeSelect = {
  id: true,
  name: true,
  address: true,
  city: true,
  department: true,
  phone: true,
  isActive: true,
  description: true,
  saleNumberPrefix: true,
  lastSaleNumber: true,
} satisfies Prisma.StoreSelect;

const emptyPage = <Item>(): Page<Item> => ({ data: [], nextCursor: null });

export async function listStores(
  db: CatalogDb,
  actor: Actor,
  { includeDeleted = false, ...filters }: CatalogFilters & { includeDeleted?: boolean | undefined },
  page: PageRequest,
): Promise<Page<StoreListItem>> {
  if (!isOwner(actor) && !actor.storeId) return emptyPage();
  const { isDeleted, ...where } = baseWhere(actor, filters);
  const scope = isOwner(actor) && includeDeleted ? where : { ...where, isDeleted };
  const rows = await db.store.findMany({
    where: {
      AND: [scope, afterCursor(page.cursor), isOwner(actor) ? {} : { id: actor.storeId ?? '' }],
    },
    select: storeSelect,
    orderBy: [...byName],
    take: page.limit + 1,
  });
  return toPage(rows, page, nameKey, (row) => row);
}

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

export async function listCashRegisters(
  db: CatalogDb,
  actor: Actor,
  filters: CatalogFilters & { storeId?: string | undefined },
  page: PageRequest,
): Promise<Page<CashRegisterListItem>> {
  if (!isOwner(actor) && !actor.storeId) return emptyPage();
  const storeId = isOwner(actor) ? filters.storeId : (actor.storeId ?? undefined);
  const { organizationId, isDeleted, name } = baseWhere(actor, filters);
  const where = { organizationId, isDeleted, ...(name ? { name } : {}) };
  const isActive = ACTIVE[filters.status ?? 'active'];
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
