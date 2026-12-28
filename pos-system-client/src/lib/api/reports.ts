import type {
  CustomerActivityReport,
  CustomerCohortsReport,
  DashboardSalesByPeriod,
  StockMovementsReport,
  TopCustomersReport,
} from '@pos/dto-types';
import type { ExcelReport } from '@pos/core/report-export';
import { toBusinessDayKey } from '@/lib/time';
import type { DateRangeFilter, ReportPeriod } from '@/interfaces/reports';

export interface RangeFilters {
  storeId?: string;
  dateRange: DateRangeFilter;
}

export interface ReportRangeQuery {
  from: string;
  to: string;
  storeId?: string;
}

export interface FinancialRangeFilters {
  storeId?: string;
  startDate: string;
  endDate: string;
}

export type ReportExportRecord = {
  report: ExcelReport;
  storeId?: string | undefined;
  startDate?: Date | string | undefined;
  endDate?: Date | string | undefined;
  period?: ReportPeriod | undefined;
};

const withStore = (storeId: string | undefined) => (storeId ? { storeId } : {});

export function toRangeQuery({ storeId, dateRange }: RangeFilters): ReportRangeQuery {
  return {
    from: toBusinessDayKey(dateRange.startDate),
    to: toBusinessDayKey(dateRange.endDate),
    ...withStore(storeId),
  };
}

export function toFinancialQuery({ storeId, startDate, endDate }: FinancialRangeFilters): ReportRangeQuery {
  return { from: toBusinessDayKey(startDate), to: toBusinessDayKey(endDate), ...withStore(storeId) };
}

export const REPORT_EXPORT_PATHS = {
  'sales.detailed': '/api/v1/reports/sales/detailed/export',
  'sales.by_product': '/api/v1/reports/sales/by-product/export',
  'sales.by_category': '/api/v1/reports/sales/by-category/export',
  'sales.by_payment_method': '/api/v1/reports/sales/by-payment-method/export',
  'sales.by_seller': '/api/v1/reports/sales/by-seller/export',
  'financial.cash_flow': '/api/v1/reports/financial/cash-flow/export',
  'financial.profit_loss': '/api/v1/reports/financial/profit-loss/export',
  'financial.profitability': '/api/v1/reports/financial/profitability/export',
  'inventory.stock_status': '/api/v1/reports/inventory/stock-status/export',
  'inventory.valuation': '/api/v1/reports/inventory/valuation/export',
  'inventory.rotation': '/api/v1/reports/inventory/rotation/export',
  'inventory.movements': '/api/v1/reports/inventory/movements/export',
  'customers.top': '/api/v1/reports/customers/top/export',
  'customers.segments': '/api/v1/reports/customers/segments/export',
  'customers.retention': '/api/v1/reports/customers/retention/export',
  'payables.debts': '/api/v1/accounts-payable/export',
  'loans.list': '/api/v1/loans/export',
  'receivables.debts': '/api/v1/accounts-receivable/export',
  'receivables.written_off': '/api/v1/accounts-receivable/written-off/export',
} as const satisfies Record<ExcelReport, string>;

export type ReportExportPath = (typeof REPORT_EXPORT_PATHS)[ExcelReport];

export interface ReportExportQuery {
  from?: string;
  to?: string;
  storeId?: string;
  period?: ReportPeriod;
}

export function toExportQuery(record: ReportExportRecord): ReportExportQuery {
  return {
    ...(record.startDate !== undefined ? { from: toBusinessDayKey(record.startDate) } : {}),
    ...(record.endDate !== undefined ? { to: toBusinessDayKey(record.endDate) } : {}),
    ...(record.storeId ? { storeId: record.storeId } : {}),
    ...(record.period ? { period: record.period } : {}),
  };
}

const FILENAME = /filename="([^"]+)"/;

export function exportFileName(disposition: string | null, report: ExcelReport): string {
  return FILENAME.exec(disposition ?? '')?.[1] ?? `${report.replace('.', '-')}.xlsx`;
}

type MovementRow = StockMovementsReport['data'][number];

export type WebMovementRow = Omit<MovementRow, 'date'> & { date: Date };

export type WebStockMovementsReport = Omit<StockMovementsReport, 'data'> & { data: WebMovementRow[] };

export function toWebMovements(report: StockMovementsReport): WebStockMovementsReport {
  return { ...report, data: report.data.map((row) => ({ ...row, date: new Date(row.date) })) };
}

type TopCustomerRow = TopCustomersReport['data'][number];

export type WebTopCustomer = Omit<TopCustomerRow, 'email' | 'lastPurchaseDay'> & {
  email?: string;
  lastPurchaseDate: Date;
};

export function toWebTopCustomers(report: TopCustomersReport): WebTopCustomer[] {
  return report.data.map(({ email, lastPurchaseDay, ...row }) => ({
    ...row,
    ...(email !== null ? { email } : {}),
    lastPurchaseDate: new Date(`${lastPurchaseDay}T12:00:00-05:00`),
  }));
}

type Cohort = CustomerCohortsReport['data'][number];

export type WebCohort = Omit<Cohort, 'retentionByMonth'> & {
  retentionByMonth: Array<Cohort['retentionByMonth'][number] & { monthLabel: string }>;
};

const MONTH_LABELS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic'];

export function monthLabel(calendarMonth: string): string {
  const [year, month] = calendarMonth.split('-').map(Number);
  return `${MONTH_LABELS[month - 1]} ${year}`;
}

export function toWebCohorts(report: CustomerCohortsReport): WebCohort[] {
  return report.data.map((cohort) => ({
    ...cohort,
    retentionByMonth: cohort.retentionByMonth.map((row) => ({ ...row, monthLabel: monthLabel(row.calendarMonth) })),
  }));
}

export type WebActivitySegment = CustomerActivityReport['data'][number];

export type SalesByPeriodPoint = DashboardSalesByPeriod['data'][number];
