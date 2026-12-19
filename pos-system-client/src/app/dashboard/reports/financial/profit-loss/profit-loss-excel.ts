import type { ProfitLossReport } from '@pos/core/financial-reports';
import type { ReportRow } from '@/lib/export/report-columns';

type ProfitLossRow = ReportRow<'financialProfitLoss'>;

const money = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0 });

export const formatProfitLossMoney = (value: number): string => money.format(value);

export function profitLossExcelRows(report: ProfitLossReport): ProfitLossRow[] {
  const { summary } = report;
  const periods = report.data.map(
    (row): ProfitLossRow => ({
      periodo: row.period,
      ingresos: money.format(row.revenue),
      costo: money.format(row.cogs),
      ganancia_bruta: money.format(row.grossProfit),
      gastos_operacion: money.format(row.operatingExpenses),
      ganancia_neta: money.format(row.netProfit),
    })
  );
  const total: ProfitLossRow = {
    periodo: 'Total',
    ingresos: money.format(summary.totalRevenue),
    costo: money.format(summary.costOfGoodsSold),
    ganancia_bruta: money.format(summary.grossProfit),
    gastos_operacion: money.format(summary.operatingExpenses),
    ganancia_neta: money.format(summary.netProfit),
  };
  const categories = summary.expensesByCategory.map(
    (category): ProfitLossRow => ({
      periodo: `Gastos: ${category.categoryName}`,
      ingresos: null,
      costo: null,
      ganancia_bruta: null,
      gastos_operacion: money.format(category.amount),
      ganancia_neta: null,
    })
  );
  return [...periods, total, ...categories];
}
