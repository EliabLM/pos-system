import type { Prisma, PrismaClient, StockMovementType } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { businessDayStart, toBusinessDay } from '../../domain/business-day.js';
import { assertOwner } from '../../domain/owner-only.js';
import { scopeBounds, unitsSoldByProduct } from './report-queries.js';
import { LAST_MOVEMENT_FIRST } from './stock.js';

export type InventoryReportDb = Pick<PrismaClient, '$queryRaw' | 'product' | 'saleItem' | 'stockMovement'>;

export interface InventoryProductFilters {
  productId?: string | undefined;
  categoryId?: string | undefined;
  brandId?: string | undefined;
}

export interface InventoryRange {
  startDate: Date | string;
  endDate: Date | string;
}

export const NO_CATEGORY_GROUP = 'Sin Categoría';
export const NO_BRAND_GROUP = 'Sin Marca';

const round2 = (value: number): number => Number(value.toFixed(2));

interface ProductLabels {
  productId: string;
  productName: string;
  sku: string | null;
  currentStock: number;
  category: string | null;
  brand: string | null;
  unitMeasure: string | null;
}

async function reportedProducts(db: InventoryReportDb, actor: Actor, filters: InventoryProductFilters) {
  const products = await db.product.findMany({
    where: {
      organizationId: actor.organizationId,
      isDeleted: false,
      isActive: true,
      ...(filters.categoryId ? { categoryId: filters.categoryId } : {}),
      ...(filters.brandId ? { brandId: filters.brandId } : {}),
      ...(filters.productId ? { id: filters.productId } : {}),
    },
    select: {
      id: true,
      name: true,
      sku: true,
      currentStock: true,
      minStock: true,
      costPrice: true,
      category: { select: { name: true } },
      brand: { select: { name: true } },
      unitMeasure: { select: { abbreviation: true } },
    },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
  });
  return products.map((product) => ({
    labels: {
      productId: product.id,
      productName: product.name,
      sku: product.sku,
      currentStock: product.currentStock,
      category: product.category?.name ?? null,
      brand: product.brand?.name ?? null,
      unitMeasure: product.unitMeasure?.abbreviation ?? null,
    } satisfies ProductLabels,
    minStock: product.minStock,
    costPrice: Number(product.costPrice),
  }));
}

export type StockStatus = 'OK' | 'LOW' | 'OUT';

export interface StockStatusRow extends ProductLabels {
  minStock: number;
  costPrice: number;
  stockValue: number;
  status: StockStatus;
}

export interface StockStatusReport {
  summary: {
    totalProducts: number;
    totalStockValue: number;
    lowStockCount: number;
    outOfStockCount: number;
    averageStockLevel: number;
  };
  data: StockStatusRow[];
  alerts: StockStatusRow[];
}

const stockStatus = (currentStock: number, minStock: number): StockStatus => {
  if (currentStock === 0) return 'OUT';
  return currentStock <= minStock ? 'LOW' : 'OK';
};

export async function getStockStatusReport(
  db: InventoryReportDb,
  actor: Actor,
  filters: InventoryProductFilters & { lowStock?: boolean | undefined; outOfStock?: boolean | undefined },
): Promise<StockStatusReport> {
  assertOwner(actor);
  let totalValue = 0;
  const data: StockStatusRow[] = [];
  for (const { labels, minStock, costPrice } of await reportedProducts(db, actor, filters)) {
    const status = stockStatus(labels.currentStock, minStock);
    if (filters.lowStock && status === 'OK') continue;
    if (filters.outOfStock && status !== 'OUT') continue;
    const value = labels.currentStock * costPrice;
    totalValue += value;
    data.push({ ...labels, minStock, costPrice, stockValue: round2(value), status });
  }

  const out = data.filter((row) => row.status === 'OUT');
  const low = data.filter((row) => row.status === 'LOW');
  const units = data.reduce((sum, row) => sum + row.currentStock, 0);
  return {
    summary: {
      totalProducts: data.length,
      totalStockValue: round2(totalValue),
      lowStockCount: low.length,
      outOfStockCount: out.length,
      averageStockLevel: data.length ? round2(units / data.length) : 0,
    },
    data,
    alerts: [...out, ...low],
  };
}

export interface ValuationRow extends ProductLabels {
  costPrice: number;
  totalValue: number;
}

export interface ValuationReport {
  summary: {
    totalInventoryValue: number;
    totalProducts: number;
    valueByCategory: Record<string, number>;
    valueByBrand: Record<string, number>;
  };
  data: ValuationRow[];
}

export async function getInventoryValuationReport(
  db: InventoryReportDb,
  actor: Actor,
  filters: InventoryProductFilters,
): Promise<ValuationReport> {
  assertOwner(actor);
  let total = 0;
  const byCategory = new Map<string, number>();
  const byBrand = new Map<string, number>();
  const data = (await reportedProducts(db, actor, filters)).map(({ labels, costPrice }) => {
    const value = labels.currentStock * costPrice;
    total += value;
    const category = labels.category ?? NO_CATEGORY_GROUP;
    byCategory.set(category, (byCategory.get(category) ?? 0) + value);
    const brand = labels.brand ?? NO_BRAND_GROUP;
    byBrand.set(brand, (byBrand.get(brand) ?? 0) + value);
    return { ...labels, costPrice, totalValue: round2(value) };
  });
  const rounded = (groups: Map<string, number>) =>
    Object.fromEntries([...groups].map(([name, value]) => [name, round2(value)]));

  return {
    summary: {
      totalInventoryValue: round2(total),
      totalProducts: data.length,
      valueByCategory: rounded(byCategory),
      valueByBrand: rounded(byBrand),
    },
    data: data.sort((a, b) => b.totalValue - a.totalValue),
  };
}

export interface RotationRow extends ProductLabels {
  totalSold: number;
  daysInInventory: number;
  rotationRate: number;
  classification: 'A' | 'B' | 'C';
}

export interface RotationReport {
  summary: {
    averageRotationRate: number;
    fastMovingCount: number;
    slowMovingCount: number;
    noMovementCount: number;
  };
  data: RotationRow[];
}

const DAY_MS = 24 * 60 * 60 * 1000;

const daysInRange = ({ startDate, endDate }: InventoryRange): number =>
  (businessDayStart(toBusinessDay(endDate)).getTime() - businessDayStart(toBusinessDay(startDate)).getTime()) / DAY_MS + 1;

interface StockBounds {
  productId: string;
  startStock: number;
  endStock: number;
}

function stockAtRangeBounds(
  db: InventoryReportDb,
  organizationId: string,
  productIds: string[],
  range: InventoryRange,
): Promise<StockBounds[]> {
  const { gte, lt } = scopeBounds(range);
  return db.$queryRaw<StockBounds[]>`
    SELECT p.id::text AS "productId",
      COALESCE(
        (SELECT m.new_stock FROM stock_movements m
          WHERE m.organization_id = p.organization_id AND m.product_id = p.id AND m.created_at < ${gte}::timestamptz
          ORDER BY m.created_at DESC, m.id DESC LIMIT 1),
        (SELECT m.previous_stock FROM stock_movements m
          WHERE m.organization_id = p.organization_id AND m.product_id = p.id AND m.created_at >= ${gte}::timestamptz
          ORDER BY m.created_at, m.id LIMIT 1),
        p.current_stock) AS "startStock",
      COALESCE(
        (SELECT m.new_stock FROM stock_movements m
          WHERE m.organization_id = p.organization_id AND m.product_id = p.id AND m.created_at < ${lt}::timestamptz
          ORDER BY m.created_at DESC, m.id DESC LIMIT 1),
        (SELECT m.previous_stock FROM stock_movements m
          WHERE m.organization_id = p.organization_id AND m.product_id = p.id AND m.created_at >= ${lt}::timestamptz
          ORDER BY m.created_at, m.id LIMIT 1),
        p.current_stock) AS "endStock"
    FROM products p
    WHERE p.organization_id = ${organizationId}::uuid AND p.id = ANY(${productIds}::uuid[])`;
}

const averageInventoryOf = ({ startStock, endStock }: StockBounds, totalSold: number): number =>
  (startStock + endStock) / 2 || totalSold / 2;

export async function getInventoryRotationReport(
  db: InventoryReportDb,
  actor: Actor,
  filters: InventoryProductFilters & InventoryRange,
): Promise<RotationReport> {
  assertOwner(actor);
  const products = await reportedProducts(db, actor, filters);
  const productIds = products.map(({ labels }) => labels.productId);
  const scope = { organizationId: actor.organizationId, startDate: filters.startDate, endDate: filters.endDate };
  const [soldByProduct, bounds] = await Promise.all([
    unitsSoldByProduct(db, scope, productIds),
    stockAtRangeBounds(db, actor.organizationId, productIds, filters),
  ]);
  const boundsByProduct = new Map(bounds.map((row) => [row.productId, row]));
  const days = daysInRange(filters);

  const rates = products.map(({ labels }) => {
    const totalSold = soldByProduct.get(labels.productId) ?? 0;
    const stock = boundsByProduct.get(labels.productId);
    const averageInventory = stock ? averageInventoryOf(stock, totalSold) : 0;
    const rate = averageInventory > 0 ? (totalSold / averageInventory) * (365 / days) : 0;
    return { labels, totalSold, rate };
  });

  return {
    summary: {
      averageRotationRate: rates.length ? round2(rates.reduce((sum, row) => sum + row.rate, 0) / rates.length) : 0,
      fastMovingCount: rates.filter((row) => row.rate >= 10).length,
      slowMovingCount: rates.filter((row) => row.rate > 0 && row.rate < 10).length,
      noMovementCount: rates.filter((row) => row.rate === 0).length,
    },
    data: rates
      .map(({ labels, totalSold, rate }) => ({
        ...labels,
        totalSold,
        daysInInventory: rate > 0 ? Math.round(365 / rate) : 0,
        rotationRate: round2(rate),
        classification: rate >= 10 ? ('A' as const) : rate >= 5 ? ('B' as const) : ('C' as const),
      }))
      .sort((a, b) => b.rotationRate - a.rotationRate),
  };
}

export const MOVEMENTS_REPORT_LIMIT = 1000;

export interface MovementReportRow {
  movementId: string;
  productId: string;
  productName: string;
  type: StockMovementType;
  quantity: number;
  previousStock: number;
  newStock: number;
  reason: string;
  date: Date;
  userName: string;
}

export interface StockMovementsReport {
  summary: { totalMovements: number; totalIn: number; totalOut: number; totalAdjustments: number };
  data: MovementReportRow[];
}

export async function getStockMovementsReport(
  db: InventoryReportDb,
  actor: Actor,
  filters: InventoryRange & { storeId?: string | undefined; productId?: string | undefined },
): Promise<StockMovementsReport> {
  assertOwner(actor);
  const where: Prisma.StockMovementWhereInput = {
    organizationId: actor.organizationId,
    createdAt: scopeBounds(filters),
    ...(filters.storeId ? { storeId: filters.storeId } : {}),
    ...(filters.productId ? { productId: filters.productId } : {}),
  };
  const [movements, totals] = await Promise.all([
    db.stockMovement.findMany({
      where,
      include: { product: { select: { name: true } }, user: { select: { name: true } } },
      orderBy: [...LAST_MOVEMENT_FIRST],
      take: MOVEMENTS_REPORT_LIMIT,
    }),
    db.stockMovement.groupBy({ by: ['type'], where, _count: { _all: true }, _sum: { quantity: true } }),
  ]);
  const sumOf = (type: StockMovementType) => totals.find((group) => group.type === type)?._sum.quantity ?? 0;

  return {
    summary: {
      totalMovements: totals.reduce((sum, group) => sum + group._count._all, 0),
      totalIn: sumOf('IN'),
      totalOut: sumOf('OUT'),
      totalAdjustments: sumOf('ADJUSTMENT'),
    },
    data: movements.map((movement) => ({
      movementId: movement.id,
      productId: movement.productId,
      productName: movement.product.name,
      type: movement.type,
      quantity: movement.quantity,
      previousStock: movement.previousStock,
      newStock: movement.newStock,
      reason: movement.reason ?? '',
      date: movement.createdAt,
      userName: movement.user?.name ?? 'Sistema',
    })),
  };
}
