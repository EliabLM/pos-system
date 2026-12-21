import type { SeriesColor } from '@/ui/theme';
import { customerRetention } from './customers/retention';
import { customerSegments } from './customers/segments';
import { topCustomers } from './customers/top';
import { cashFlow } from './financial/cash-flow';
import { profitLoss } from './financial/profit-loss';
import { profitability } from './financial/profitability';
import { inventoryMovements } from './inventory/movements';
import { inventoryRotation } from './inventory/rotation';
import { inventoryStockStatus } from './inventory/stock-status';
import { inventoryValuation } from './inventory/valuation';
import type { Report } from './report-definition';
import { salesByCategory } from './sales/by-category';
import { salesByPaymentMethod } from './sales/by-payment-method';
import { salesByProduct } from './sales/by-product';
import { salesBySeller } from './sales/by-seller';
import { salesDetailed } from './sales/detailed';

export interface ReportGroup {
  title: string;
  color: SeriesColor;
  reports: readonly Report[];
}

export const REPORT_GROUPS: readonly ReportGroup[] = [
  {
    title: 'Ventas',
    color: 'green',
    reports: [salesDetailed, salesByProduct, salesByCategory, salesByPaymentMethod, salesBySeller],
  },
  {
    title: 'Inventario',
    color: 'blue',
    reports: [inventoryStockStatus, inventoryMovements, inventoryValuation, inventoryRotation],
  },
  {
    title: 'Financieros',
    color: 'orange',
    reports: [profitLoss, profitability, cashFlow],
  },
  {
    title: 'Clientes',
    color: 'purple',
    reports: [topCustomers, customerSegments, customerRetention],
  },
];

export const findReport = (slug: string): Report | undefined =>
  REPORT_GROUPS.flatMap((group) => group.reports).find((report) => report.slug === slug);
