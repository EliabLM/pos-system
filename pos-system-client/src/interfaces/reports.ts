export type ReportPeriod = 'day' | 'week' | 'month' | 'year';

export type ExportFormat = 'pdf' | 'excel';

export type PDFOrientation = 'portrait' | 'landscape';

export interface DateRangeFilter {
  startDate: Date;
  endDate: Date;
}

export interface ReportFilters {
  storeId?: string;
  dateRange: DateRangeFilter;
  period?: ReportPeriod;
}

export interface ReportData<T> {
  filters: ReportFilters;
  generatedAt: Date;
  data: T;
  summary?: ReportSummary;
}

export interface ReportSummary {
  totalRecords: number;
  periodLabel: string;
  metadata?: Record<string, string | number | boolean>;
}

export interface PDFGeneratorOptions {
  elementId: string;
  filename: string;
  orientation?: PDFOrientation;
  title?: string;
  includeDate?: boolean;
  scale?: number;
}

export interface ExcelGeneratorOptions {
  filename: string;
  columns: Record<string, string>;
  sheetName?: string;
  includeHeaders?: boolean;
  autoWidth?: boolean;
  includeDate?: boolean;
}

export interface ExportProgress {
  isExporting: boolean;
  progress: number;
  currentStep: string;
  error: string | null;
}

export interface ChartDataPoint {
  label: string;
  value: number;
  period?: string;
  category?: string;
}

export interface ChartConfig {
  title: string;
  description?: string;
  dataKey: string;
  xAxisKey: string;
  yAxisKey: string;
  colors?: string[];
}

export interface ChartWrapperProps {
  title: string;
  description?: string;
  loading?: boolean;
  error?: string | null;
  isEmpty?: boolean;
  emptyMessage?: string;
  children: React.ReactNode;
  chartId?: string;
  className?: string;
}

export interface ProfitMargin {
  revenue: number;
  cost: number;
  profit: number;
  marginPercentage: number;
}

export interface GrowthRate {
  current: number;
  previous: number;
  difference: number;
  growthPercentage: number;
  isPositive: boolean;
}

export interface ComparisonResult<T> {
  current: T[];
  previous: T[];
  changes: ChangeData[];
  summary: ComparisonSummary;
}

export interface ChangeData {
  metric: string;
  currentValue: number;
  previousValue: number;
  change: number;
  changePercentage: number;
  isPositive: boolean;
}

export interface ComparisonSummary {
  totalChanges: number;
  positiveChanges: number;
  negativeChanges: number;
  overallTrend: 'up' | 'down' | 'stable';
}

export interface DateRangePreset {
  label: string;
  getValue: () => DateRangeFilter;
}

export interface DateRangePickerProps {
  value: DateRangeFilter;
  onChange: (range: DateRangeFilter) => void;
  presets?: DateRangePreset[];
  minDate?: Date;
  maxDate?: Date;
  disabled?: boolean;
  className?: string;
}

export interface ReportHeaderProps {
  title: string;
  description?: string;
  onExportPDF?: () => void;
  onExportExcel?: () => void;
  isExporting?: boolean;
  showExport?: boolean;
  children?: React.ReactNode;
  className?: string;
}

export interface ReportFiltersProps {
  dateRange: DateRangeFilter;
  onDateRangeChange: (range: DateRangeFilter) => void;
  storeId?: string;
  onStoreChange?: (storeId: string | undefined) => void;
  showStoreFilter?: boolean;
  additionalFilters?: React.ReactNode;
  className?: string;
}

export interface ExportMenuProps {
  onExportPDF: () => void;
  onExportExcel: () => void;
  isExporting: boolean;
  disabled?: boolean;
  className?: string;
}

export interface AggregationResult<T> {
  period: string;
  data: T[];
  count: number;
  sum?: Record<string, number>;
  average?: Record<string, number>;
  min?: Record<string, number>;
  max?: Record<string, number>;
}

export interface GroupByResult<T> {
  key: string;
  items: T[];
  count: number;
}

export interface SummaryConfig {
  field: string;
  aggregationType: 'sum' | 'average' | 'min' | 'max' | 'count';
}

export interface SalesReportFilters extends ReportFilters {
  productId?: string;
  categoryId?: string;
  brandId?: string;
  paymentMethodId?: string;
  sellerId?: string;
  customerId?: string;
}

export type {
  SalesSummary,
  SalesPeriodRow as SalesPeriodData,
  ProductSalesReportRow as TopProductData,
  CategorySalesReportRow,
  PaymentMethodSalesReportRow,
  SellerSalesReportRow,
} from '@pos/core/sales-reports';

export interface TodayStockFilters {
  productId?: string;
  categoryId?: string;
  brandId?: string;
  lowStock?: boolean;
  outOfStock?: boolean;
}

export interface InventoryReportFilters extends ReportFilters, TodayStockFilters {}

export interface StockSummary {
  totalProducts: number;
  totalStockValue: number;
  lowStockCount: number;
  outOfStockCount: number;
  averageStockLevel: number;
}

export interface StockMovementData {
  movementId: string;
  productId: string;
  productName: string;
  type: 'IN' | 'OUT' | 'ADJUSTMENT';
  quantity: number;
  previousStock: number;
  newStock: number;
  reason: string;
  date: Date;
  userName: string;
}

export interface FinancialReportFilters extends ReportFilters {
  includeExpenses?: boolean;
  categoryId?: string;
}

export interface FinancialSummary {
  totalRevenue: number;
  totalCost: number;
  grossProfit: number;
  grossProfitMargin: number;
  netProfit: number;
  netProfitMargin: number;
  expenses: number;
}

export interface ProfitLossData {
  revenue: number;
  costOfGoodsSold: number;
  grossProfit: number;
  operatingExpenses: number;
  netProfit: number;
  grossMargin: number;
  netMargin: number;
}

export interface CustomerReportFilters extends ReportFilters {
  customerId?: string;
  city?: string;
  department?: string;
  minPurchases?: number;
}

export interface CustomerSummary {
  totalCustomers: number;
  activeCustomers: number;
  newCustomers: number;
  totalPurchases: number;
  averagePurchaseValue: number;
  customerLifetimeValue: number;
}

export interface TopCustomerData {
  customerId: string;
  customerName: string;
  email?: string;
  totalPurchases: number;
  totalSpent: number;
  averageTicket: number;
  lastPurchaseDate: Date;
  frequency: number;
}

export interface CustomerRetentionData {
  retentionRate: number;
  churnRate: number;
  activeCustomers: number;
  inactiveCustomers: number;
  newCustomers: number;
  returningCustomers: number;
  averageDaysBetweenPurchases: number;
}

export interface CohortData {
  cohortMonth: string;
  cohortSize: number;
  retentionByMonth: Array<{
    month: number;
    calendarMonth: string;
    monthLabel: string;
    retainedCustomers: number;
    retentionRate: number;
  }>;
}

export interface CustomerActivitySegment {
  segment: string;
  customerCount: number;
  percentage: number;
  averageSpent: number;
  daysSinceLastPurchase?: number;
}

export interface SupplierReportFilters extends ReportFilters {
  supplierId?: string;
}

export interface SupplierSummary {
  totalSuppliers: number;
  totalPurchases: number;
  totalSpent: number;
  averagePurchaseValue: number;
}

export interface SupplierPurchaseData {
  supplierId: string;
  supplierName: string;
  totalPurchases: number;
  totalSpent: number;
  averageOrderValue: number;
  lastPurchaseDate: Date;
}

export interface ReportCard {
  id: string;
  title: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  href: string;
  category: 'sales' | 'inventory' | 'financial' | 'customer' | 'supplier';
  enabled: boolean;
}

export interface ReportCategory {
  id: string;
  title: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  reports: ReportCard[];
}
