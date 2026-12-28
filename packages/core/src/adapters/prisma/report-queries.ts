import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import {
  BUSINESS_TIME_ZONE,
  businessDayBounds,
  businessDayStart,
  businessPeriodStart,
  toBusinessDay,
  type BusinessPeriod,
} from '../../domain/business-day.js';

type RawDb = Pick<PrismaClient, '$queryRaw'>;

export const reportableSales = {
  isDeleted: false,
  status: { not: 'CANCELLED' },
} satisfies Prisma.SaleWhereInput;

export interface SaleScope {
  organizationId: string;
  startDate: Date | string;
  endDate: Date | string;
  storeId?: string | null | undefined;
  customerId?: string | null | undefined;
  sellerId?: string | null | undefined;
}

export type SaleFilters = Omit<SaleScope, 'startDate' | 'endDate'>;

export function scopeBounds(scope: Pick<SaleScope, 'startDate' | 'endDate'>): { gte: Date; lt: Date } {
  return {
    gte: businessDayStart(toBusinessDay(scope.startDate)),
    lt: businessDayBounds(toBusinessDay(scope.endDate)).lt,
  };
}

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

export const periodOfDay = (day: string, period: BusinessPeriod): string => businessPeriodStart(day, period);

const BUCKET_FORMAT = { hour: 'YYYY-MM-DD HH24:00', day: 'YYYY-MM-DD', month: 'YYYY-MM-01' } as const;

export interface BucketTotalsRow {
  key: string;
  sales: number;
  total: number;
}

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
  day: string;
  sales: number;
  revenue: number;
  items: number;
  cost: number;
}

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
      SELECT s.d, sum(si.quantity) AS items, sum(si.quantity * si.unit_cost) AS cost
      FROM s
      JOIN sale_items si ON si.sale_id = s.id AND si.is_deleted = false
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

export interface DailyExpenseRow {
  day: string;
  categoryId: string;
  categoryName: string;
  amount: number;
}

export const dailyExpensesByCategory = (
  db: RawDb,
  scope: Pick<SaleScope, 'organizationId' | 'startDate' | 'endDate' | 'storeId'>,
): Promise<DailyExpenseRow[]> => {
  const storeId = scope.storeId ?? null;
  return db.$queryRaw<DailyExpenseRow[]>`
    SELECT to_char(e.expense_date, 'YYYY-MM-DD') AS day,
           ec.id::text AS "categoryId",
           ec.name AS "categoryName",
           sum(e.amount)::float8 AS amount
    FROM expenses e
    JOIN expense_categories ec ON ec.id = e.category_id AND ec.organization_id = e.organization_id
    WHERE e.organization_id = ${scope.organizationId}::uuid
      AND e.is_deleted = false
      AND (${storeId}::uuid IS NULL OR e.store_id = ${storeId}::uuid)
      AND e.expense_date >= ${toBusinessDay(scope.startDate)}::date
      AND e.expense_date <= ${toBusinessDay(scope.endDate)}::date
    GROUP BY 1, 2, 3
    ORDER BY 1`;
};

export interface DailyExpenseByMethodRow {
  day: string;
  method: string;
  amount: number;
}

export const dailyExpensesByMethod = (
  db: RawDb,
  scope: Pick<SaleScope, 'organizationId' | 'startDate' | 'endDate' | 'storeId'>,
): Promise<DailyExpenseByMethodRow[]> => {
  const storeId = scope.storeId ?? null;
  return db.$queryRaw<DailyExpenseByMethodRow[]>`
    SELECT to_char(e.expense_date, 'YYYY-MM-DD') AS day,
           pm.name AS method,
           sum(e.amount)::float8 AS amount
    FROM expenses e
    JOIN payment_methods pm ON pm.id = e.payment_method_id AND pm.organization_id = e.organization_id
    WHERE e.organization_id = ${scope.organizationId}::uuid
      AND e.is_deleted = false
      AND (${storeId}::uuid IS NULL OR e.store_id = ${storeId}::uuid)
      AND e.expense_date >= ${toBusinessDay(scope.startDate)}::date
      AND e.expense_date <= ${toBusinessDay(scope.endDate)}::date
    GROUP BY 1, 2
    ORDER BY 1`;
};

export const dailySupplierPaymentsByMethod = (
  db: RawDb,
  scope: Pick<SaleScope, 'organizationId' | 'startDate' | 'endDate'>,
): Promise<DailyExpenseByMethodRow[]> =>
  db.$queryRaw<DailyExpenseByMethodRow[]>`
    SELECT to_char(sp.payment_date, 'YYYY-MM-DD') AS day,
           pm.name AS method,
           sum(sp.amount)::float8 AS amount
    FROM supplier_payments sp
    JOIN payment_methods pm ON pm.id = sp.payment_method_id AND pm.organization_id = sp.organization_id
    WHERE sp.organization_id = ${scope.organizationId}::uuid
      AND sp.is_deleted = false
      AND sp.payment_date >= ${toBusinessDay(scope.startDate)}::date
      AND sp.payment_date <= ${toBusinessDay(scope.endDate)}::date
    GROUP BY 1, 2
    ORDER BY 1`;

export const dailyLoansReceivedByMethod = (
  db: RawDb,
  scope: Pick<SaleScope, 'organizationId' | 'startDate' | 'endDate'>,
): Promise<DailyExpenseByMethodRow[]> =>
  db.$queryRaw<DailyExpenseByMethodRow[]>`
    SELECT to_char(l.disbursed_on, 'YYYY-MM-DD') AS day,
           pm.name AS method,
           sum(l.disbursed_amount)::float8 AS amount
    FROM loans l
    JOIN payment_methods pm ON pm.id = l.payment_method_id AND pm.organization_id = l.organization_id
    WHERE l.organization_id = ${scope.organizationId}::uuid
      AND l.is_deleted = false
      AND l.disbursed_on IS NOT NULL
      AND l.disbursed_amount IS NOT NULL
      AND l.disbursed_on >= ${toBusinessDay(scope.startDate)}::date
      AND l.disbursed_on <= ${toBusinessDay(scope.endDate)}::date
    GROUP BY 1, 2
    ORDER BY 1`;

export const dailyLoanPaymentsByMethod = (
  db: RawDb,
  scope: Pick<SaleScope, 'organizationId' | 'startDate' | 'endDate'>,
): Promise<DailyExpenseByMethodRow[]> =>
  db.$queryRaw<DailyExpenseByMethodRow[]>`
    SELECT to_char(lp.payment_date, 'YYYY-MM-DD') AS day,
           pm.name AS method,
           sum(lp.amount)::float8 AS amount
    FROM loan_payments lp
    JOIN loans l ON l.id = lp.loan_id AND l.organization_id = lp.organization_id
    JOIN payment_methods pm ON pm.id = lp.payment_method_id AND pm.organization_id = lp.organization_id
    WHERE lp.organization_id = ${scope.organizationId}::uuid
      AND lp.is_deleted = false
      AND l.is_deleted = false
      AND lp.payment_date >= ${toBusinessDay(scope.startDate)}::date
      AND lp.payment_date <= ${toBusinessDay(scope.endDate)}::date
    GROUP BY 1, 2
    ORDER BY 1`;

export interface DailyAmountRow {
  day: string;
  amount: number;
}

export const dailyLoanInterest = (
  db: RawDb,
  scope: Pick<SaleScope, 'organizationId' | 'startDate' | 'endDate'>,
): Promise<DailyAmountRow[]> =>
  db.$queryRaw<DailyAmountRow[]>`
    SELECT day, sum(amount)::float8 AS amount
    FROM (
      SELECT to_char(lp.payment_date, 'YYYY-MM-DD') AS day, lp.interest AS amount
      FROM loan_payments lp
      JOIN loans l ON l.id = lp.loan_id AND l.organization_id = lp.organization_id
      WHERE lp.organization_id = ${scope.organizationId}::uuid
        AND lp.is_deleted = false
        AND l.is_deleted = false
        AND lp.payment_date >= ${toBusinessDay(scope.startDate)}::date
        AND lp.payment_date <= ${toBusinessDay(scope.endDate)}::date
      UNION ALL
      SELECT to_char(l.loan_date, 'YYYY-MM-DD') AS day, l.principal - l.disbursed_amount AS amount
      FROM loans l
      WHERE l.organization_id = ${scope.organizationId}::uuid
        AND l.is_deleted = false
        AND l.disbursed_amount IS NOT NULL
        AND l.loan_date >= ${toBusinessDay(scope.startDate)}::date
        AND l.loan_date <= ${toBusinessDay(scope.endDate)}::date
    ) charges
    WHERE amount > 0
    GROUP BY day
    ORDER BY day`;

export interface SellerSalesRow {
  sellerId: string;
  sellerName: string;
  sales: number;
  revenue: number;
  items: number;
}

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

export const dailyPaymentsByMethod = (db: RawDb, scope: SaleScope): Promise<DailyPaymentRow[]> => {
  const v = scopeValues(scope);
  return db.$queryRaw<DailyPaymentRow[]>`
    SELECT to_char(sp.payment_date AT TIME ZONE ${BUSINESS_TIME_ZONE}, 'YYYY-MM-DD') AS day,
           pm.name AS method,
           coalesce(sum(sp.amount), 0)::float8 AS amount
    FROM sale_payments sp
    LEFT JOIN sales s ON s.id = sp.sale_id
    LEFT JOIN customer_opening_balances ob ON ob.id = sp.customer_opening_balance_id
    JOIN payment_methods pm ON pm.id = sp.payment_method_id
    WHERE sp.is_deleted = false AND pm.type <> 'CREDIT'::payment_type
      AND sp.organization_id = ${v.organizationId}::uuid
      AND sp.payment_date >= ${v.gte}::timestamptz AND sp.payment_date < ${v.lt}::timestamptz
      AND (
        (s.id IS NOT NULL
          AND s.is_deleted = false AND s.status <> 'CANCELLED'::sale_status
          AND (${v.storeId}::uuid IS NULL OR s.store_id = ${v.storeId}::uuid)
          AND (${v.customerId}::uuid IS NULL OR s.customer_id = ${v.customerId}::uuid)
          AND (${v.sellerId}::uuid IS NULL OR s.seller_id = ${v.sellerId}::uuid))
        OR (ob.id IS NOT NULL
          AND ${v.sellerId}::uuid IS NULL
          AND (${v.storeId}::uuid IS NULL OR ob.store_id = ${v.storeId}::uuid)
          AND (${v.customerId}::uuid IS NULL OR ob.customer_id = ${v.customerId}::uuid))
      )
    GROUP BY 1, 2`;
};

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
      OR: collectedPaymentOwners(scope),
    },
    _sum: { amount: true },
    _count: { _all: true },
  });

function collectedPaymentOwners(scope: SaleScope): Prisma.SalePaymentWhereInput[] {
  const sales: Prisma.SalePaymentWhereInput = { sale: saleFiltersWhere(scope) };
  if (scope.sellerId) return [sales];
  return [
    sales,
    {
      openingBalance: {
        organizationId: scope.organizationId,
        ...(scope.storeId ? { storeId: scope.storeId } : {}),
        ...(scope.customerId ? { customerId: scope.customerId } : {}),
      },
    },
  ];
}

export interface ProductSalesRow {
  productId: string;
  quantity: number;
  revenue: number;
  sales: number;
}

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
  categoryId: string | null;
  categoryName: string | null;
  sales: number;
  revenue: number;
  cost: number;
}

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
           coalesce(sum(si.quantity * si.unit_cost), 0)::float8 AS cost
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
  month: string;
}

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

export async function salesPerProduct<P extends { id: string }>(
  db: Pick<PrismaClient, 'saleItem'>,
  itemWhere: Prisma.SaleItemWhereInput,
  loadProducts: (ids: string[]) => Promise<P[]>,
): Promise<Array<{ product: P; quantity: number; revenue: number; cost: number; lines: number }>> {
  const groups = await db.saleItem.groupBy({
    by: ['productId', 'unitCost'],
    where: itemWhere,
    _sum: { quantity: true, subtotal: true },
    _count: { _all: true },
  });
  if (groups.length === 0) return [];
  const cents = (amount: Prisma.Decimal | null) => Math.round(Number(amount ?? 0) * 100);
  const sold = new Map<string, { quantity: number; revenueCents: number; costCents: number; lines: number }>();
  for (const group of groups) {
    const quantity = group._sum.quantity ?? 0;
    const row = sold.get(group.productId) ?? { quantity: 0, revenueCents: 0, costCents: 0, lines: 0 };
    sold.set(group.productId, {
      quantity: row.quantity + quantity,
      revenueCents: row.revenueCents + cents(group._sum.subtotal),
      costCents: row.costCents + cents(group.unitCost) * quantity,
      lines: row.lines + group._count._all,
    });
  }
  const products = new Map((await loadProducts([...sold.keys()])).map((p) => [p.id, p]));
  return [...sold.entries()].flatMap(([productId, row]) => {
    const product = products.get(productId);
    if (!product) return [];
    return [
      {
        product,
        quantity: row.quantity,
        revenue: row.revenueCents / 100,
        cost: row.costCents / 100,
        lines: row.lines,
      },
    ];
  });
}
