import { Prisma } from '@/generated/prisma/client';
import {
  BUSINESS_TIME_ZONE,
  BusinessPeriod,
  businessDayRange,
  businessPeriodKey,
  startOfBusinessDay,
} from '@/lib/time';
import { prisma } from '../utils';

/**
 * Aggregations for reports and the dashboard that Prisma's `groupBy` cannot
 * express (business day buckets, joins). NOT server actions: the caller has
 * already authorized the actor and passes its organization. Every query
 * filters `organization_id` and binds values as parameters.
 *
 * Sums come back as `float8` (numbers): the reports already worked with
 * `Number(decimal)` and round to two decimals.
 */

/**
 * Sales every report reads (#124): live and not cancelled. PENDING and
 * OVERDUE (credit) sales DO count: they are real sales, only not collected
 * yet. The dashboard uses the same criterion.
 */
export const reportableSales = {
  isDeleted: false,
  status: { not: 'CANCELLED' },
} satisfies Prisma.SaleWhereInput;

/** Sales a report reads: one organization, one business-day range, optional store/customer/seller. */
export interface SaleScope {
  organizationId: string;
  startDate: Date | string;
  endDate: Date | string;
  storeId?: string;
  customerId?: string;
  sellerId?: string;
}

type SaleFilters = Omit<SaleScope, 'startDate' | 'endDate'>;

const optional = (value: string | undefined, column: string): Prisma.Sql =>
  value ? Prisma.sql` AND ${Prisma.raw(column)} = ${value}::uuid` : Prisma.empty;

/** WHERE conditions over `sales s` for a scope (whole business days). */
export const saleConditions = (scope: SaleScope): Prisma.Sql =>
  saleConditionsBetween(scope, businessDayRange(scope.startDate, scope.endDate));

/** WHERE conditions over `sales s` between two exact instants. */
const saleConditionsBetween = (
  scope: SaleFilters,
  range: { gte: Date; lte: Date }
): Prisma.Sql => Prisma.sql`${liveSales(scope)} AND ${between('s.sale_date', range)}`;

/** Same, without any date: which sales of `sales s` a report reads. */
const liveSales = (scope: SaleFilters): Prisma.Sql =>
  Prisma.sql`s.organization_id = ${scope.organizationId}::uuid
    AND s.is_deleted = false
    AND s.status <> 'CANCELLED'::sale_status${optional(scope.storeId, 's.store_id')}${optional(
      scope.customerId,
      's.customer_id'
    )}${optional(scope.sellerId, 's.seller_id')}`;

const between = (column: string, { gte, lte }: { gte: Date; lte: Date }): Prisma.Sql =>
  Prisma.sql`${Prisma.raw(column)} >= ${gte.toISOString()}::timestamptz
    AND ${Prisma.raw(column)} <= ${lte.toISOString()}::timestamptz`;

/** Business day (America/Bogota) of a timestamptz column, as `YYYY-MM-DD`. */
const businessDay = (column: string): Prisma.Sql =>
  Prisma.sql`to_char(${Prisma.raw(column)} AT TIME ZONE ${BUSINESS_TIME_ZONE}, 'YYYY-MM-DD')`;

const BUCKET_FORMAT = { hour: 'YYYY-MM-DD HH24:00', day: 'YYYY-MM-DD', month: 'YYYY-MM-01' } as const;

export interface BucketTotalsRow {
  /** `businessPeriodKey` of the bucket: `YYYY-MM-DD HH:00`, `YYYY-MM-DD` or `YYYY-MM-01`. */
  key: string;
  sales: number;
  total: number;
}

/** Sale count and total per business hour, day or month between two exact instants. */
export const salesTotalsByBucket = (
  scope: Omit<SaleScope, 'startDate' | 'endDate'>,
  range: { gte: Date; lte: Date },
  bucket: keyof typeof BUCKET_FORMAT
): Promise<BucketTotalsRow[]> =>
  prisma.$queryRaw<BucketTotalsRow[]>(Prisma.sql`
    SELECT to_char(s.sale_date AT TIME ZONE ${BUSINESS_TIME_ZONE}, ${BUCKET_FORMAT[bucket]}) AS key,
           count(*)::int AS sales,
           coalesce(sum(s.total), 0)::float8 AS total
    FROM sales s
    WHERE ${saleConditionsBetween(scope, range)}
    GROUP BY 1`);

/** Key of the `period` that contains a business day (`YYYY-MM-DD`). */
export const periodOfDay = (day: string, period: BusinessPeriod): string =>
  businessPeriodKey(startOfBusinessDay(day), period);

export interface DailySalesRow {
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
export const dailySales = (scope: SaleScope): Promise<DailySalesRow[]> =>
  prisma.$queryRaw<DailySalesRow[]>(Prisma.sql`
    WITH s AS (
      SELECT s.id, s.total, (s.sale_date AT TIME ZONE ${BUSINESS_TIME_ZONE})::date AS d
      FROM sales s
      WHERE ${saleConditions(scope)}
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
    LEFT JOIN items ON items.d = per_day.d`);

export interface SellerSalesRow {
  sellerId: string;
  sellerName: string;
  sales: number;
  revenue: number;
  items: number;
}

/** Sales per attributed seller (not the user who registered them). */
export const salesBySeller = (scope: SaleScope): Promise<SellerSalesRow[]> =>
  prisma.$queryRaw<SellerSalesRow[]>(Prisma.sql`
    WITH s AS (
      SELECT s.id, s.total, s.seller_id FROM sales s WHERE ${saleConditions(scope)}
    ),
    per_seller AS (
      SELECT seller_id, count(*) AS sales, sum(total) AS revenue FROM s GROUP BY seller_id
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
    ORDER BY revenue DESC`);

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
export const dailyPaymentsByMethod = (scope: SaleScope): Promise<DailyPaymentRow[]> =>
  prisma.$queryRaw<DailyPaymentRow[]>(Prisma.sql`
    SELECT ${businessDay('sp.payment_date')} AS day,
           pm.name AS method,
           coalesce(sum(sp.amount), 0)::float8 AS amount
    FROM sale_payments sp
    JOIN sales s ON s.id = sp.sale_id
    JOIN payment_methods pm ON pm.id = sp.payment_method_id
    WHERE sp.is_deleted = false AND pm.type <> 'CREDIT'::payment_type AND ${liveSales(scope)}
      AND ${between('sp.payment_date', businessDayRange(scope.startDate, scope.endDate))}
    GROUP BY 1, 2`);

/** Payments collected in the scope's days (by payment date): total and count per method. */
export const salePaymentsByMethod = (scope: SaleScope, paymentMethodId?: string) =>
  prisma.salePayment.groupBy({
    by: ['paymentMethodId'],
    where: {
      isDeleted: false,
      paymentMethodId,
      paymentMethod: { type: { not: 'CREDIT' } },
      paymentDate: businessDayRange(scope.startDate, scope.endDate),
      sale: {
        organizationId: scope.organizationId,
        ...reportableSales,
        storeId: scope.storeId,
        customerId: scope.customerId,
        sellerId: scope.sellerId,
      },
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

/** Best-selling products of the scope by revenue, plus the revenue of all products. */
export const topProductsByRevenue = async (
  scope: SaleScope,
  limit: number
): Promise<{ rows: ProductSalesRow[]; totalRevenue: number }> => {
  const rows = await prisma.$queryRaw<(ProductSalesRow & { totalRevenue: number })[]>(Prisma.sql`
    SELECT si.product_id::text AS "productId",
           sum(si.quantity)::int AS quantity,
           sum(si.subtotal)::float8 AS revenue,
           count(DISTINCT si.sale_id)::int AS sales,
           (sum(sum(si.subtotal)) OVER ())::float8 AS "totalRevenue"
    FROM sale_items si
    JOIN sales s ON s.id = si.sale_id
    WHERE si.is_deleted = false AND ${saleConditions(scope)}
    GROUP BY si.product_id
    ORDER BY revenue DESC
    LIMIT ${limit}`);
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

export interface CustomerMonthRow {
  customerId: string;
  /** Business month `YYYY-MM` with at least one purchase. */
  month: string;
}

/** Months (business time) in which each live customer of the organization bought (cancelled sales excluded). */
export const customerPurchaseMonths = (organizationId: string): Promise<CustomerMonthRow[]> =>
  prisma.$queryRaw<CustomerMonthRow[]>(Prisma.sql`
    SELECT s.customer_id::text AS "customerId",
           to_char(s.sale_date AT TIME ZONE ${BUSINESS_TIME_ZONE}, 'YYYY-MM') AS month
    FROM sales s
    JOIN customers c ON c.id = s.customer_id AND c.organization_id = s.organization_id AND c.is_deleted = false
    WHERE s.organization_id = ${organizationId}::uuid AND s.is_deleted = false
      AND s.status <> 'CANCELLED'::sale_status
    GROUP BY 1, 2`);

/**
 * Units, revenue and live line count per product for the sales in `where`,
 * grouped in the database, with the product (for its cost and labels).
 * Cost = units × the product's current cost price, as before.
 */
export async function salesPerProduct<P extends { id: string; costPrice: Prisma.Decimal }>(
  itemWhere: Prisma.SaleItemWhereInput,
  loadProducts: (ids: string[]) => Promise<P[]>
): Promise<Array<{ product: P; quantity: number; revenue: number; cost: number; lines: number }>> {
  const groups = await prisma.saleItem.groupBy({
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
    return [{
      product,
      quantity,
      revenue: Number(group._sum.subtotal ?? 0),
      cost: Number(product.costPrice) * quantity,
      lines: group._count._all,
    }];
  });
}
