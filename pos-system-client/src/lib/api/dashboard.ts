import type {
  DashboardCashStatus,
  DashboardKpis,
  DashboardSalesByPeriod,
  DashboardStockAlerts,
  DashboardTopProducts,
} from '@pos/dto-types';
import type {
  BelowCostSummary,
  CashStatus,
  DashboardKPIs,
  SalesByPeriod,
  StockAlert,
  TopProduct,
} from '@/interfaces/dashboard';

export const BELOW_COST_CARD_LIMIT = 5;
export const BELOW_COST_PAGE_SIZE = 100;
export const BELOW_COST_MAX_PAGES = 20;

const imagePath = (url: string | null): string | null => (url ? new URL(url).pathname : null);

export function toWebKpis({ today, change }: DashboardKpis): DashboardKPIs {
  return {
    totalSales: today.revenue,
    totalRevenue: today.revenue,
    totalTransactions: today.salesCount,
    averageTicket: today.averageTicket,
    salesChange: change.revenue,
    transactionsChange: change.salesCount,
    averageTicketChange: change.averageTicket,
  };
}

export function toWebSalesByPeriod({ data }: DashboardSalesByPeriod): SalesByPeriod[] {
  return data.map((bucket) => ({
    date: bucket.period,
    sales: bucket.revenue,
    transactions: bucket.salesCount,
    averageTicket: bucket.averageTicket,
  }));
}

export function toWebTopProducts({ data }: DashboardTopProducts): TopProduct[] {
  return data.map(({ categoryName, brandName, productImage, ...product }) => ({
    ...product,
    productImage: imagePath(productImage),
    categoryName: categoryName ?? undefined,
    brandName: brandName ?? undefined,
  }));
}

export function toWebStockAlerts({ data }: DashboardStockAlerts): StockAlert[] {
  return data.map(({ daysUntilStockout, categoryName, brandName, productImage, ...alert }) => ({
    ...alert,
    productImage: imagePath(productImage),
    ...(daysUntilStockout !== null && { daysUntilStockout }),
    categoryName: categoryName ?? undefined,
    brandName: brandName ?? undefined,
  }));
}

export function toWebCashStatus({ data }: DashboardCashStatus): CashStatus[] {
  return data;
}

interface BelowCostRow {
  id: string;
  name: string;
  salePrice: number;
  costPrice?: number;
  lossPerUnit?: number | null;
}

export function toBelowCostSummary(rows: readonly BelowCostRow[]): BelowCostSummary {
  const products = rows.map((row) => ({
    id: row.id,
    name: row.name,
    costPrice: row.costPrice ?? 0,
    salePrice: row.salePrice,
    lossPerUnit: row.lossPerUnit ?? (row.costPrice ?? 0) - row.salePrice,
  }));
  return { total: products.length, products: products.slice(0, BELOW_COST_CARD_LIMIT) };
}
