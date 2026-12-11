import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import {
  BUSINESS_TIME_ZONE,
  businessDayBounds,
  businessDayStart,
  businessPeriodStart,
  toBusinessDay,
  type BusinessPeriod,
} from '../../domain/business-day.js';

/**
 * The queries every report shares (#28, #359): the reports of the web and the
 * API, the dashboard and the assistant read the sales through these, so a
 * number is computed in one place. NOT use cases: the caller has already
 * authorized the actor and passes its organization. Every query filters
 * `organization_id` and binds values as parameters.
 *
 * Only types are imported from Prisma, and the SQL is one tagged template per
 * query (an optional filter is `$n IS NULL OR …`): the unit tests of the web
 * bundle this module.
 *
 * Sums come back as `float8` (numbers): amounts are COP, and the reports round
 * them to two decimals.
 */

type RawDb = Pick<PrismaClient, '$queryRaw'>;

/**
 * Sales every report reads (#124): live and not cancelled. PENDING and
 * OVERDUE (credit) sales DO count: they are real sales, only not collected
 * yet. The dashboard uses the same criterion.
 */
export const reportableSales = {
  isDeleted: false,
  status: { not: 'CANCELLED' },
} satisfies Prisma.SaleWhereInput;

/**
 * Sales a report reads: one organization, whole business days (America/Bogota)
 * from `startDate` to `endDate`, both included, and optionally one store,
 * customer or attributed seller. A `YYYY-MM-DD` date is that business day; an
 * instant, the business day it falls in.
 */
export interface SaleScope {
  organizationId: string;
  startDate: Date | string;
  endDate: Date | string;
  storeId?: string | null | undefined;
  customerId?: string | null | undefined;
  sellerId?: string | null | undefined;
}

export type SaleFilters = Omit<SaleScope, 'startDate' | 'endDate'>;

/** The instants of a scope: from 00:00 of the first business day to 00:00 of the day after the last one. */
export function scopeBounds(scope: Pick<SaleScope, 'startDate' | 'endDate'>): { gte: Date; lt: Date } {
  return {
    gte: businessDayStart(toBusinessDay(scope.startDate)),
    lt: businessDayBounds(toBusinessDay(scope.endDate)).lt,
  };
}

/** The scope as a Prisma filter of sales, for the `groupBy` and `aggregate` reads. */
export function saleWhere(scope: SaleScope): Prisma.SaleWhereInput {
  return {
    ...saleFiltersWhere(scope),
    saleDate: scopeBounds(scope),
  };
}

function saleFiltersWhere(scope: SaleFilters): Prisma.SaleWhereInput {
  return {
    organizationId: scope.organizationId,
    ...reportableSales,
    ...(scope.storeId ? { storeId: scope.storeId } : {}),
    ...(scope.customerId ? { customerId: scope.customerId } : {}),
    ...(scope.sellerId ? { sellerId: scope.sellerId } : {}),
  };
}

/** Number of sales of the scope, what they add up to and the average one (the dashboard). */
export const salesTotals = async (db: Pick<PrismaClient, 'sale'>, scope: SaleScope) => {
  const totals = await db.sale.aggregate({
    where: saleWhere(scope),
    _count: { id: true },
    _sum: { total: true },
    _avg: { total: true },
  });
  return {
    sales: totals._count.id,
    revenue: Number(totals._sum.total ?? 0),
    average: Number(totals._avg.total ?? 0),
  };
};

/** Units sold of each of these products in the scope (the stock alerts). A product without sales has no entry. */
export const unitsSoldByProduct = async (
  db: Pick<PrismaClient, 'saleItem'>,
  scope: SaleScope,
  productIds: string[],
): Promise<Map<string, number>> => {
  const groups = await db.saleItem.groupBy({
    by: ['productId'],
    where: { productId: { in: productIds }, isDeleted: false, sale: saleWhere(scope) },
    _sum: { quantity: true },
  });
  return new Map(groups.map((group) => [group.productId, group._sum.quantity ?? 0]));
};

/** The key of the period (`YYYY-MM-DD`, its first business day) that contains a business day. */
export const periodOfDay = (day: string, period: BusinessPeriod): string => businessPeriodStart(day, period);

const BUCKET_FORMAT = { hour: 'YYYY-MM-DD HH24:00', day: 'YYYY-MM-DD', month: 'YYYY-MM-01' } as const;

export interface BucketTotalsRow {
  /** The bucket: `YYYY-MM-DD HH:00`, `YYYY-MM-DD` or `YYYY-MM-01` (business time). */
  key: string;
  sales: number;
  total: number;
}

/** Sale count and total per business hour, day or month between two exact instants (the dashboard). */
export const salesTotalsByBucket = (
  db: RawDb,
  scope: SaleFilters,
  range: { gte: Date; lte: Date },
  bucket: keyof typeof BUCKET_FORMAT,
): Promise<BucketTotalsRow[]> => {
  const { organizationId, storeId = null, customerId = null, sellerId = null } = scope;
  return db.$queryRaw<BucketTotalsRow[]>`
    SELECT to_char(s.sale_date AT TIME ZONE ${BUSINESS_TIME_ZONE}, ${BUCKET_FORMAT[bucket]}) AS key,
           count(*)::int AS sales,
           coalesce(sum(s.total), 0)::float8 AS total
    FROM sales s
    WHERE s.organization_id = ${organizationId}::uuid
      AND s.is_deleted = false AND s.status <> 'CANCELLED'::sale_status
      AND (${storeId}::uuid IS NULL OR s.store_id = ${storeId}::uuid)
      AND (${customerId}::uuid IS NULL OR s.customer_id = ${customerId}::uuid)
      AND (${sellerId}::uuid IS NULL OR s.seller_id = ${sellerId}::uuid)
      AND s.sale_date >= ${range.gte.toISOString()}::timestamptz
      AND s.sale_date <= ${range.lte.toISOString()}::timestamptz
    GROUP BY 1`;
};

/** The bound values of a scope, in the order the queries below use them. */
function scopeValues(scope: SaleScope) {
  const { gte, lt } = scopeBounds(scope);
  return {
    organizationId: scope.organizationId,
    storeId: scope.storeId ?? null,
    customerId: scope.customerId ?? null,
    sellerId: scope.sellerId ?? null,
    gte: gte.toISOString(),
    lt: lt.toISOString(),
  };
}

export interface DailySalesRow {
  /** Business day, `YYYY-MM-DD`. */
  day: string;
  sales: number;
  revenue: number;
  items: number;
  /** Units sold × the product's current cost price. */
  cost: number;
}

/**
 * Sales per business day: count, revenue (sale totals), units and cost of
 * their live items. Sales and items are aggregated per day separately and
 * joined (one pass each), instead of a subquery per sale.
 */
export const dailySales = (db: RawDb, scope: SaleScope): Promise<DailySalesRow[]> => {
  const v = scopeValues(scope);
  return db.$queryRaw<DailySalesRow[]>`
    WITH s AS (
      SELECT s.id, s.total, (s.sale_date AT TIME ZONE ${BUSINESS_TIME_ZONE})::date AS d
      FROM sales s
      WHERE s.organization_id = ${v.organizationId}::uuid
        AND s.is_deleted = false AND s.status <> 'CANCELLED'::sale_status
        AND (${v.storeId}::uuid IS NULL OR s.store_id = ${v.storeId}::uuid)
        AND (${v.customerId}::uuid IS NULL OR s.customer_id = ${v.customerId}::uuid)
        AND (${v.sellerId}::uuid IS NULL OR s.seller_id = ${v.sellerId}::uuid)
        AND s.sale_date >= ${v.gte}::timestamptz AND s.sale_date < ${v.lt}::timestamptz
    ),
    per_day AS (
      SELECT d, count(*) AS sales, sum(total) AS revenue FROM s GROUP BY d
    ),
    items AS (
      SELECT s.d, sum(si.quantity) AS items, sum(si.quantity * p.cost_price) AS cost
      FROM s
      JOIN sale_items si ON si.sale_id = s.id AND si.is_deleted = false
      JOIN products p ON p.id = si.product_id
      GROUP BY s.d
    )
    SELECT to_char(per_day.d, 'YYYY-MM-DD') AS day,
           per_day.sales::int AS sales,
           coalesce(per_day.revenue, 0)::float8 AS revenue,
           coalesce(items.items, 0)::int AS items,
           coalesce(items.cost, 0)::float8 AS cost
    FROM per_day
    LEFT JOIN items ON items.d = per_day.d
    ORDER BY per_day.d`;
};

export interface SellerSalesRow {
  sellerId: string;
  sellerName: string;
  sales: number;
  revenue: number;
  items: number;
}

/** Sales per attributed seller (not the user who registered them), the largest revenue first. */
export const salesBySeller = (db: RawDb, scope: SaleScope): Promise<SellerSalesRow[]> => {
  const v = scopeValues(scope);
  return db.$queryRaw<SellerSalesRow[]>`
    WITH s AS (
      SELECT s.id, s.total, s.seller_id FROM sales s
      WHERE s.organization_id = ${v.organizationId}::uuid
        AND s.is_deleted = false AND s.status <> 'CANCELLED'::sale_status
        AND (${v.storeId}::uuid IS NULL OR s.store_id = ${v.storeId}::uuid)
        AND (${v.customerId}::uuid IS NULL OR s.customer_id = ${v.customerId}::uuid)
        AND (${v.sellerId}::uuid IS NULL OR s.seller_id = ${v.sellerId}::uuid)
        AND s.sale_date >= ${v.gte}::timestamptz AND s.sale_date < ${v.lt}::timestamptz
    ),
    per_seller AS (
      SELECT s.seller_id, count(*) AS sales, sum(total) AS revenue FROM s GROUP BY s.seller_id
    ),
    items AS (
      SELECT s.seller_id, sum(si.quantity) AS items
      FROM s JOIN sale_items si ON si.sale_id = s.id AND si.is_deleted = false
      GROUP BY s.seller_id
    )
    SELECT per_seller.seller_id::text AS "sellerId",
           se.name AS "sellerName",
           per_seller.sales::int AS sales,
           coalesce(per_seller.revenue, 0)::float8 AS revenue,
           coalesce(items.items, 0)::int AS items
    FROM per_seller
    JOIN sellers se ON se.id = per_seller.seller_id
    LEFT JOIN items ON items.seller_id = per_seller.seller_id
    ORDER BY revenue DESC, se.name`;
};

export interface DailyPaymentRow {
  day: string;
  method: string;
  amount: number;
}

/**
 * Money collected per payment method (#177): a payment with the Crédito method
 * (sales registered before #120) is the debt, not money, and its abonos are
 * already their own rows. Same rule as the sale balance.
 *
 * The money belongs to the day it was paid (#184): the range and the grouping
 * use `payment_date`, whenever the sale was made.
 *
 * Here: per business day of the payment and payment method name.
 */
export const dailyPaymentsByMethod = (db: RawDb, scope: SaleScope): Promise<DailyPaymentRow[]> => {
  const v = scopeValues(scope);
  return db.$queryRaw<DailyPaymentRow[]>`
    SELECT to_char(sp.payment_date AT TIME ZONE ${BUSINESS_TIME_ZONE}, 'YYYY-MM-DD') AS day,
           pm.name AS method,
           coalesce(sum(sp.amount), 0)::float8 AS amount
    FROM sale_payments sp
    JOIN sales s ON s.id = sp.sale_id
    JOIN payment_methods pm ON pm.id = sp.payment_method_id
    WHERE sp.is_deleted = false AND pm.type <> 'CREDIT'::payment_type
      AND s.organization_id = ${v.organizationId}::uuid
      AND s.is_deleted = false AND s.status <> 'CANCELLED'::sale_status
      AND (${v.storeId}::uuid IS NULL OR s.store_id = ${v.storeId}::uuid)
      AND (${v.customerId}::uuid IS NULL OR s.customer_id = ${v.customerId}::uuid)
      AND (${v.sellerId}::uuid IS NULL OR s.seller_id = ${v.sellerId}::uuid)
      AND sp.payment_date >= ${v.gte}::timestamptz AND sp.payment_date < ${v.lt}::timestamptz
    GROUP BY 1, 2`;
};

/** Payments collected in the scope's days (by payment date, #184): total and count per method. */
export const salePaymentsByMethod = (
  db: Pick<PrismaClient, 'salePayment'>,
  scope: SaleScope,
  paymentMethodId?: string,
) =>
  db.salePayment.groupBy({
    by: ['paymentMethodId'],
    where: {
      isDeleted: false,
      ...(paymentMethodId ? { paymentMethodId } : {}),
      paymentMethod: { type: { not: 'CREDIT' } },
      paymentDate: scopeBounds(scope),
      sale: saleFiltersWhere(scope),
    },
    _sum: { amount: true },
    _count: { _all: true },
  });

export interface ProductSalesRow {
  productId: string;
  quantity: number;
  revenue: number;
  sales: number;
}

/** Best-selling products of the scope by revenue, plus the revenue of all products (the dashboard). */
export const topProductsByRevenue = async (
  db: RawDb,
  scope: SaleScope,
  limit: number,
): Promise<{ rows: ProductSalesRow[]; totalRevenue: number }> => {
  const v = scopeValues(scope);
  const rows = await db.$queryRaw<(ProductSalesRow & { totalRevenue: number })[]>`
    SELECT si.product_id::text AS "productId",
           sum(si.quantity)::int AS quantity,
           sum(si.subtotal)::float8 AS revenue,
           count(DISTINCT si.sale_id)::int AS sales,
           (sum(sum(si.subtotal)) OVER ())::float8 AS "totalRevenue"
    FROM sale_items si
    JOIN sales s ON s.id = si.sale_id
    WHERE si.is_deleted = false
      AND s.organization_id = ${v.organizationId}::uuid
      AND s.is_deleted = false AND s.status <> 'CANCELLED'::sale_status
      AND (${v.storeId}::uuid IS NULL OR s.store_id = ${v.storeId}::uuid)
      AND (${v.customerId}::uuid IS NULL OR s.customer_id = ${v.customerId}::uuid)
      AND (${v.sellerId}::uuid IS NULL OR s.seller_id = ${v.sellerId}::uuid)
      AND s.sale_date >= ${v.gte}::timestamptz AND s.sale_date < ${v.lt}::timestamptz
    GROUP BY si.product_id
    ORDER BY revenue DESC
    LIMIT ${limit}`;
  return {
    rows: rows.map((row) => ({
      productId: row.productId,
      quantity: row.quantity,
      revenue: row.revenue,
      sales: row.sales,
    })),
    totalRevenue: rows[0]?.totalRevenue ?? 0,
  };
};

export interface CategorySalesRow {
  /** null: the products without a category. */
  categoryId: string | null;
  categoryName: string | null;
  /** Sales with at least one line of the category. */
  sales: number;
  revenue: number;
  /** Units sold × the product's current cost price. */
  cost: number;
}

/**
 * Sales per product category (#359): revenue of the lines, their cost and how
 * many sales carry the category. A product deleted after it was sold still
 * counts, as in the other reports.
 */
export const salesByCategory = (
  db: RawDb,
  scope: SaleScope,
  categoryId?: string,
): Promise<CategorySalesRow[]> => {
  const v = scopeValues(scope);
  const category = categoryId ?? null;
  return db.$queryRaw<CategorySalesRow[]>`
    SELECT p.category_id::text AS "categoryId",
           c.name AS "categoryName",
           count(DISTINCT s.id)::int AS sales,
           coalesce(sum(si.subtotal), 0)::float8 AS revenue,
           coalesce(sum(si.quantity * p.cost_price), 0)::float8 AS cost
    FROM sale_items si
    JOIN sales s ON s.id = si.sale_id
    JOIN products p ON p.id = si.product_id
    LEFT JOIN categories c ON c.id = p.category_id
    WHERE si.is_deleted = false
      AND s.organization_id = ${v.organizationId}::uuid
      AND s.is_deleted = false AND s.status <> 'CANCELLED'::sale_status
      AND (${v.storeId}::uuid IS NULL OR s.store_id = ${v.storeId}::uuid)
      AND (${v.customerId}::uuid IS NULL OR s.customer_id = ${v.customerId}::uuid)
      AND (${v.sellerId}::uuid IS NULL OR s.seller_id = ${v.sellerId}::uuid)
      AND s.sale_date >= ${v.gte}::timestamptz AND s.sale_date < ${v.lt}::timestamptz
      AND (${category}::uuid IS NULL OR p.category_id = ${category}::uuid)
    GROUP BY p.category_id, c.name
    ORDER BY revenue DESC`;
};

export interface CustomerMonthRow {
  customerId: string;
  /** Business month `YYYY-MM` with at least one purchase. */
  month: string;
}

/**
 * Months (business time) in which each live customer of the organization bought
 * (cancelled sales excluded), optionally only in one store.
 */
export const customerPurchaseMonths = (
  db: RawDb,
  organizationId: string,
  storeId: string | null = null,
): Promise<CustomerMonthRow[]> =>
  db.$queryRaw<CustomerMonthRow[]>`
    SELECT s.customer_id::text AS "customerId",
           to_char(s.sale_date AT TIME ZONE ${BUSINESS_TIME_ZONE}, 'YYYY-MM') AS month
    FROM sales s
    JOIN customers c ON c.id = s.customer_id AND c.organization_id = s.organization_id AND c.is_deleted = false
    WHERE s.organization_id = ${organizationId}::uuid AND s.is_deleted = false
      AND s.status <> 'CANCELLED'::sale_status
      AND (${storeId}::uuid IS NULL OR s.store_id = ${storeId}::uuid)
    GROUP BY 1, 2`;

/**
 * Units, revenue and live line count per product for the sale items in
 * `where`, grouped in the database, with the product (for its cost and
 * labels). Cost = units × the product's current cost price.
 */
export async function salesPerProduct<P extends { id: string; costPrice: Prisma.Decimal }>(
  db: Pick<PrismaClient, 'saleItem'>,
  itemWhere: Prisma.SaleItemWhereInput,
  loadProducts: (ids: string[]) => Promise<P[]>,
): Promise<Array<{ product: P; quantity: number; revenue: number; cost: number; lines: number }>> {
  const groups = await db.saleItem.groupBy({
    by: ['productId'],
    where: itemWhere,
    _sum: { quantity: true, subtotal: true },
    _count: { _all: true },
  });
  if (groups.length === 0) return [];
  const products = new Map((await loadProducts(groups.map((g) => g.productId))).map((p) => [p.id, p]));
  return groups.flatMap((group) => {
    const product = products.get(group.productId);
    if (!product) return [];
    const quantity = group._sum.quantity ?? 0;
    return [
      {
        product,
        quantity,
        revenue: Number(group._sum.subtotal ?? 0),
        cost: Number(product.costPrice) * quantity,
        lines: group._count._all,
      },
    ];
  });
}
