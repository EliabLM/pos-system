import { isBusinessDay, type BusinessPeriod } from './business-day.js';
import { RuleError } from './errors.js';

export const EXCEL_REPORTS = {
  'sales.detailed': { label: 'Ventas detallado', ranged: true },
  'sales.by_product': { label: 'Ventas por producto', ranged: true },
  'sales.by_category': { label: 'Ventas por categoría', ranged: true },
  'sales.by_payment_method': { label: 'Ventas por medio de pago', ranged: true },
  'sales.by_seller': { label: 'Ventas por vendedor', ranged: true },
  'financial.cash_flow': { label: 'Entradas y salidas de dinero', ranged: true },
  'financial.profit_loss': { label: 'Estado de resultados', ranged: true },
  'financial.profitability': { label: 'Rentabilidad', ranged: true },
  'inventory.stock_status': { label: 'Estado del inventario', ranged: false },
  'inventory.valuation': { label: 'Valorización del inventario', ranged: false },
  'inventory.rotation': { label: 'Rotación del inventario', ranged: true },
  'inventory.movements': { label: 'Movimientos de inventario', ranged: true },
  'customers.top': { label: 'Mejores clientes', ranged: true },
  'customers.segments': { label: 'Segmentos de clientes', ranged: true },
  'customers.retention': { label: 'Retención de clientes', ranged: true },
  'payables.debts': { label: 'Cuentas por pagar', ranged: false },
  'loans.list': { label: 'Préstamos', ranged: false },
  'receivables.debts': { label: 'Cuentas por cobrar', ranged: false, admin: true },
  'receivables.written_off': { label: 'Saldos perdidos', ranged: false, admin: true },
} as const satisfies Record<string, { label: string; ranged: boolean; admin?: boolean }>;

export type ExcelReport = keyof typeof EXCEL_REPORTS;

export const EXCEL_REPORT_CODES = Object.keys(EXCEL_REPORTS) as [ExcelReport, ...ExcelReport[]];

export const isExcelReport = (value: unknown): value is ExcelReport =>
  typeof value === 'string' && Object.hasOwn(EXCEL_REPORTS, value);

export const exportableByAdmin = (report: unknown): boolean =>
  isExcelReport(report) && (EXCEL_REPORTS[report] as { admin?: boolean }).admin === true;

export interface ReportExportFilters {
  from?: string | undefined;
  to?: string | undefined;
  storeId?: string | undefined;
  period?: BusinessPeriod | undefined;
  categoryId?: string | undefined;
  brandId?: string | undefined;
  productId?: string | undefined;
  paymentMethodId?: string | undefined;
  lowStock?: boolean | undefined;
  outOfStock?: boolean | undefined;
}

const EXTRA_FILTERS = ['categoryId', 'brandId', 'productId', 'paymentMethodId', 'lowStock', 'outOfStock'] as const;

export interface ReportExport {
  report: ExcelReport;
  filters: ReportExportFilters;
}

export const UNKNOWN_REPORT_MESSAGE = 'Ese reporte no se exporta a Excel';
export const RANGE_REQUIRED_MESSAGE = 'Indica el rango de fechas del reporte (AAAA-MM-DD)';
export const NO_RANGE_MESSAGE = 'Este reporte es del stock de hoy: no lleva rango de fechas';
export const REVERSED_RANGE_MESSAGE = 'La fecha inicial no puede ser posterior a la final';
export const PERIOD_MESSAGE = 'Solo el reporte de ventas detallado se agrupa por período';

export function checkReportExport({ report, filters }: { report: unknown; filters: ReportExportFilters }): ReportExport {
  if (!isExcelReport(report)) throw new RuleError('INVALID', UNKNOWN_REPORT_MESSAGE);
  const { from, to, storeId, period } = filters;
  if (EXCEL_REPORTS[report].ranged) {
    if (!from || !to || !isBusinessDay(from) || !isBusinessDay(to)) throw new RuleError('INVALID', RANGE_REQUIRED_MESSAGE);
    if (from > to) throw new RuleError('INVALID', REVERSED_RANGE_MESSAGE);
  } else if (from !== undefined || to !== undefined) {
    throw new RuleError('INVALID', NO_RANGE_MESSAGE);
  }
  if (period !== undefined && report !== 'sales.detailed') throw new RuleError('INVALID', PERIOD_MESSAGE);
  return {
    report,
    filters: {
      ...(from !== undefined ? { from } : {}),
      ...(to !== undefined ? { to } : {}),
      ...(storeId !== undefined ? { storeId } : {}),
      ...(period !== undefined ? { period } : {}),
      ...Object.fromEntries(EXTRA_FILTERS.flatMap((key) => (filters[key] !== undefined ? [[key, filters[key]]] : []))),
    },
  };
}
