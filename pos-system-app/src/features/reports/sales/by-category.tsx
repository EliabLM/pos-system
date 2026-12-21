import { unwrap } from '@pos/api-client';
import type { SalesByCategoryReport } from '@pos/dto-types';

import { price } from '@/features/products/format';
import { api } from '@/features/session/app-session';
import { BarChart } from '@/ui/charts';
import { Bars, ReportList, Section, Stat, Stats, toneOfProfit } from '../blocks';
import { count, percent, sumOf } from '../format';
import { defineReport } from '../report-screen';
import { distributionBars } from './distribution';
import { marginBadge } from './margin-badge';

const categories = (total: number) => count(total, 'categoría', 'categorías');
const keyOf = (category: { categoryId: string | null }) => category.categoryId ?? 'none';

const COMPARED = 5;

function Content({ data: { data } }: { data: SalesByCategoryReport }) {
  const revenue = price.format(sumOf(data, (category) => category.revenue));
  const profit = sumOf(data, (category) => category.profit);
  const compared = data.slice(0, COMPARED);
  return (
    <>
      <Stats>
        <Stat wide label="Categorías" value={categories(data.length)} />
        <Stat label="Ingresos totales" value={revenue} />
        <Stat label="Ganancia total" value={price.format(profit)} tone={toneOfProfit(profit)} />
      </Stats>
      <Section title="Distribución por categoría" description="Porcentaje de ingresos por categoría">
        <Bars
          rows={distributionBars(
            data.map((category) => ({ key: keyOf(category), label: category.categoryName, percentage: category.percentage })),
            (hidden) => `Otras ${categories(hidden)}`,
          )}
        />
      </Section>
      <Section
        title="Comparación de categorías"
        description={
          data.length > COMPARED
            ? `Ingresos y ganancias de las ${COMPARED} categorías con más ingresos`
            : 'Ingresos y ganancias por categoría'
        }>
        <BarChart
          labels={compared.map((category) => category.categoryName)}
          series={[
            { name: 'Ingresos', color: 'blue', values: compared.map((category) => category.revenue) },
            { name: 'Ganancia', color: 'green', values: compared.map((category) => category.profit) },
          ]}
          formatValue={price.format}
          accessibilityLabel="Gráfica de la comparación de categorías"
        />
      </Section>
      <Section
        title="Detalle de categorías"
        description="Lista completa de categorías con métricas de ventas"
        aside={`Total ${revenue} · 100 %`}>
        <ReportList
          seeAll={(total) => `Ver las ${categories(total)}`}
          rows={data.map((category) => ({
            key: keyOf(category),
            title: category.categoryName,
            detail: `${count(category.salesCount, 'venta', 'ventas')} · Ganancia ${price.format(category.profit)}`,
            badge: marginBadge(category.profitMargin),
            value: price.format(category.revenue),
            note: `${percent(category.percentage)} del total`,
          }))}
        />
      </Section>
    </>
  );
}

export const salesByCategory = defineReport<SalesByCategoryReport>({
  slug: 'sales-by-category',
  title: 'Ventas por categoría',
  description: 'Distribución de ventas por categorías de productos con porcentajes',
  read: (query) => unwrap(api.GET('/api/v1/reports/sales/by-category', { params: { query } })),
  excel: (query, signal) =>
    api.GET('/api/v1/reports/sales/by-category/export', { params: { query }, parseAs: 'arrayBuffer', signal }),
  isEmpty: ({ data }) => data.length === 0,
  Content,
});
