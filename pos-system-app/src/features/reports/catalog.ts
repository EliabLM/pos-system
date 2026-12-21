import type { SeriesColor } from '@/ui/theme';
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
];

export const findReport = (slug: string): Report | undefined =>
  REPORT_GROUPS.flatMap((group) => group.reports).find((report) => report.slug === slug);
