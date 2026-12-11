import type { Prisma, PrismaClient, StockMovementType } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { businessDayStart, toBusinessDay } from '../../domain/business-day.js';
import { assertOwner } from '../../domain/owner-only.js';
import { saleWhere, scopeBounds } from './report-queries.js';
import { LAST_MOVEMENT_FIRST } from './stock.js';

/**
 * The four inventory reports (#360): stock status, valuation, rotation and
 * movements. The owner's only, as in the web. The web's actions and the API
 * call these, so both give the same numbers.
 *
 * Stock status and valuation are today's stock; rotation and movements take a
 * range of business days of America/Bogota. Amounts are COP rounded to two
 * decimals.
 */

/** The read access the four reports need. */
export type InventoryReportDb = Pick<PrismaClient, 'product' | 'saleItem' | 'stockMovement'>;

export interface InventoryProductFilters {
  productId?: string | undefined;
  categoryId?: string | undefined;
  brandId?: string | undefined;
}

export interface InventoryRange {
  /** First business day, `YYYY-MM-DD` (or an instant: its business day). */
  startDate: Date | string;
  /** Last business day, included. */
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
  /** Abbreviation of its unit of measure. */
  unitMeasure: string | null;
}

/** Live, active products of the organization (they are not per store), by name. */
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

// ---------------------------------------------------------------------------
// Stock status

export type StockStatus = 'OK' | 'LOW' | 'OUT';

export interface StockStatusRow extends ProductLabels {
  minStock: number;
  costPrice: number;
  /** Stock × cost price. */
  stockValue: number;
  /** OUT: no stock. LOW: at or under the minimum. */
  status: StockStatus;
}

export interface StockStatusReport {
  /** Of the products in `data`. */
  summary: {
    totalProducts: number;
    totalStockValue: number;
    lowStockCount: number;
    outOfStockCount: number;
    averageStockLevel: number;
  };
  /** By name. */
  data: StockStatusRow[];
  /** The LOW and OUT ones, out of stock first. */
  alerts: StockStatusRow[];
}

const stockStatus = (currentStock: number, minStock: number): StockStatus => {
  if (currentStock === 0) return 'OUT';
  return currentStock <= minStock ? 'LOW' : 'OK';
};

/** Today's stock of each product against its minimum. `lowStock` keeps LOW and OUT; `outOfStock`, OUT. */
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

// ---------------------------------------------------------------------------
// Valuation

export interface ValuationRow extends ProductLabels {
  costPrice: number;
  /** Stock × cost price. */
  totalValue: number;
}

export interface ValuationReport {
  summary: {
    totalInventoryValue: number;
    totalProducts: number;
    valueByCategory: Record<string, number>;
    valueByBrand: Record<string, number>;
  };
  /** The largest value first. */
  data: ValuationRow[];
}

/** What today's stock is worth at cost: per product, per category and per brand. */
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

// ---------------------------------------------------------------------------
// Rotation

export interface RotationRow extends ProductLabels {
  /** Units sold in the range. */
  totalSold: number;
  /** 365 ÷ rotation rate; 0 without sales. */
  daysInInventory: number;
  /** Times a year the average inventory is sold, at the pace of the range. */
  rotationRate: number;
  /** A: 10 or more a year. B: 5 or more. C: under 5. */
  classification: 'A' | 'B' | 'C';
}

export interface RotationReport {
  summary: {
    averageRotationRate: number;
    /** Rate of 10 or more. */
    fastMovingCount: number;
    /** Sold, with a rate under 10. */
    slowMovingCount: number;
    /** Nothing sold in the range. */
    noMovementCount: number;
  };
  /** The fastest first. */
  data: RotationRow[];
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Business days of the range, both ends included. */
const daysInRange = ({ startDate, endDate }: InventoryRange): number =>
  (businessDayStart(toBusinessDay(endDate)).getTime() - businessDayStart(toBusinessDay(startDate)).getTime()) / DAY_MS + 1;

/**
 * How fast each product sells: units sold over the average inventory (today's
 * stock plus what was sold, halved), annualized by the days of the range.
 */
export async function getInventoryRotationReport(
  db: InventoryReportDb,
  actor: Actor,
  filters: InventoryProductFilters & InventoryRange,
): Promise<RotationReport> {
  assertOwner(actor);
  const products = await reportedProducts(db, actor, filters);
  const sold = products.length
    ? await db.saleItem.groupBy({
        by: ['productId'],
        where: {
          isDeleted: false,
          productId: { in: products.map(({ labels }) => labels.productId) },
          sale: saleWhere({ organizationId: actor.organizationId, startDate: filters.startDate, endDate: filters.endDate }),
        },
        _sum: { quantity: true },
      })
    : [];
  const soldByProduct = new Map(sold.map((group) => [group.productId, group._sum.quantity ?? 0]));
  const days = daysInRange(filters);

  const rates = products.map(({ labels }) => {
    const totalSold = soldByProduct.get(labels.productId) ?? 0;
    const averageInventory = (labels.currentStock + totalSold) / 2;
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

// ---------------------------------------------------------------------------
// Movements

/** Movements the report lists in detail (the summary counts all of them). */
export const MOVEMENTS_REPORT_LIMIT = 1000;

export interface MovementReportRow {
  movementId: string;
  productId: string;
  productName: string;
  type: StockMovementType;
  /** Units that came in or went out; for an Ajuste, the stock it left. */
  quantity: number;
  previousStock: number;
  newStock: number;
  /** Empty without one. */
  reason: string;
  date: Date;
  /** `Sistema` when no person is recorded. */
  userName: string;
}

export interface StockMovementsReport {
  /** Of every movement of the range: how many, and the sum of `quantity` per type. */
  summary: { totalMovements: number; totalIn: number; totalOut: number; totalAdjustments: number };
  /** The `MOVEMENTS_REPORT_LIMIT` most recent, newest first. */
  data: MovementReportRow[];
}

/** The stock movements of the range, optionally of one store or one product. */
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
