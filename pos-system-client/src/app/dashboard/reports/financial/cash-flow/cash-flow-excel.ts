import type { CashFlowReport } from '@pos/core/financial-reports';
import type { ReportRow } from '@/lib/export/report-columns';

type CashFlowRow = ReportRow<'financialCashFlow'>;

const money = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0 });

export const formatCashFlowMoney = (value: number): string => money.format(value);

export function cashFlowExcelRows(report: CashFlowReport): CashFlowRow[] {
  const { summary } = report;
  const periods = report.data.map(
    (row): CashFlowRow => ({
      periodo: row.period,
      entradas: money.format(row.inflows),
      salidas: money.format(row.outflows),
      flujo_neto: money.format(row.net),
    })
  );
  const total: CashFlowRow = {
    periodo: 'Total',
    entradas: money.format(summary.cashInflows),
    salidas: money.format(summary.cashOutflows),
    flujo_neto: money.format(summary.netCashFlow),
  };
  const methods = summary.outflowsByMethod.map(
    (method): CashFlowRow => ({
      periodo: `Salidas: ${method.method}`,
      entradas: null,
      salidas: money.format(method.amount),
      flujo_neto: null,
    })
  );
  return [...periods, total, ...methods];
}
