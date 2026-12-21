import type { BelowCostProduct } from '@pos/core/products';

export interface DashboardKPIs {
  totalSales: number;
  totalTransactions: number;
  averageTicket: number;

  salesChange?: number;
  transactionsChange?: number;
  averageTicketChange?: number;

  totalRevenue: number;
  cancelledTransactions?: number;
  pendingTransactions?: number;
}

export interface SalesByPeriod {
  date: string;
  sales: number;
  transactions: number;
  averageTicket: number;
}

export interface SalesChartData {
  data: SalesByPeriod[];
  period: 'day' | 'week' | 'month' | 'custom';
  dateFrom: Date;
  dateTo: Date;
}

export interface TopProduct {
  productId: string;
  productName: string;
  productImage?: string | null;
  quantitySold: number;
  totalRevenue: number;
  numberOfSales: number;
  percentageOfTotal: number;

  categoryName?: string;
  brandName?: string;
  currentStock?: number;
}

export interface StockAlert {
  productId: string;
  productName: string;
  productImage?: string | null;
  currentStock: number;
  minStock: number;
  stockDifference: number;
  percentageRemaining: number;

  severity: 'critical' | 'warning' | 'info';

  dailySalesAverage: number;

  daysUntilStockout?: number;

  categoryName?: string;
  brandName?: string;
  sku?: string | null;
  barcode?: string | null;
}

export interface CashStatus {
  paymentMethodId: string;
  paymentMethodName: string;
  paymentType: 'CASH' | 'CARD' | 'TRANSFER' | 'CREDIT' | 'CHECK' | 'OTHER';

  totalAmount: number;
  transactionCount: number;
  percentageOfTotal: number;
  averageTransactionAmount: number;

  icon?: string;
  color?: string;
}

export interface DashboardData {
  kpis: DashboardKPIs;
  salesChart: SalesChartData;
  topProducts: TopProduct[];
  stockAlerts: StockAlert[];
  cashStatus: CashStatus[];

  lastUpdated: Date;
  storeId?: string | null;
  storeName?: string | null;
}

export interface DashboardFilters {
  dateFrom: Date;
  dateTo: Date;
  storeId?: string | null;
  period?: 'today' | 'yesterday' | 'week' | 'month' | 'year' | 'custom';
}

export type PeriodPreset = 'today' | 'yesterday' | 'thisWeek' | 'lastWeek' | 'thisMonth' | 'lastMonth' | 'custom';

export interface DateRange {
  from: Date;
  to: Date;
  preset?: PeriodPreset;
}

export interface BelowCostSummary {
  total: number;
  products: BelowCostProduct[];
}
