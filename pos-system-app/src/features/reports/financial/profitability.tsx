import { unwrap } from '@pos/api-client';
import type { ProfitabilityReport } from '@pos/dto-types';

import { price } from '@/features/products/format';
import { api } from '@/features/session/app-session';
import { shortMoney } from '@/ui/charts/scale';
import { Bars, Footnote, ReportList, Section, Stat, Stats, toneOfProfit, type ListRow, type Tone } from '../blocks';
import { count, percent } from '../format';
import { defineReport } from '../report-screen';

const HIGH_MARGIN = 30;
const FAIR_MARGIN = 15;
const TOP = 10;

const products = (total: number) => count(total, 'producto', 'productos');
const categories = (total: number) => count(total, 'categoría', 'categorías');

const toneOfMargin = (margin: number): Tone =>
  margin > HIGH_MARGIN ? 'positive' : margin > FAIR_MARGIN ? 'info' : margin < 0 ? 'negative' : 'warning';

const marginBadge = (margin: number): NonNullable<ListRow['badge']> => ({
  text: percent(margin),
  label: `Margen ${percent(margin)}`,
  tone: toneOfMargin(margin),
});

const earned = (row: { profit: number; margin: number }) => ({
  value: price.format(row.profit),
  valueTone: toneOfProfit(row.profit) === 'negative' ? ('negative' as const) : undefined,
  note: 'Ganancia',
  badge: marginBadge(row.margin),
});

function Content({ data: { summary, byProduct, byCategory } }: { data: ProfitabilityReport }) {
  const byRevenue = [...byProduct].sort((a, b) => b.revenue - a.revenue);
  const topMargin = byProduct[0];
  const topRevenue = byRevenue[0];
  return (
    <>
      <Stats>
        <Stat wide label="Margen promedio" value={percent(summary.averageMargin)} />
        <Stat
          label="Mayor margen"
          lines={2}
          value={summary.topMarginProduct ?? 'N/A'}
          note={topMargin && percent(topMargin.margin)}
        />
        <Stat
          label="Mayor ingreso"
          lines={2}
          value={summary.topRevenueProduct ?? 'N/A'}
          note={topRevenue && price.format(topRevenue.revenue)}
        />
      </Stats>
      <Section title="Los 10 productos con más margen" description="Productos con los mejores márgenes de ganancia">
        <Bars
          rows={byProduct.slice(0, TOP).map((product) => ({
            key: product.productId,
            label: product.productName,
            size: product.margin,
            value: percent(product.margin),
            color: 'green',
          }))}
        />
      </Section>
      <Section title="Los 10 productos con más ingresos" description="Productos que generan mayores ingresos">
        <Bars
          rows={byRevenue.slice(0, TOP).map((product) => ({
            key: product.productId,
            label: product.productName,
            size: product.revenue,
            value: shortMoney(product.revenue),
          }))}
        />
      </Section>
      <Section
        title="Rentabilidad por producto"
        description="Todos los productos ordenados por margen de ganancia"
        aside={products(byProduct.length)}>
        <ReportList
          ranked={false}
          seeAll={(total) => `Ver los ${products(total)}`}
          rows={byProduct.map((product) => ({
            key: product.productId,
            title: product.productName,
            detail: `${count(product.units, 'ud', 'uds')} · Ingresos ${price.format(product.revenue)} · Costo ${price.format(product.cost)}`,
            ...earned(product),
          }))}
        />
      </Section>
      <Section
        title="Rentabilidad por categoría"
        description="Análisis de rentabilidad agrupado por categorías"
        aside={categories(byCategory.length)}>
        <ReportList
          ranked={false}
          seeAll={(total) => `Ver las ${categories(total)}`}
          rows={byCategory.map((category) => ({
            key: category.categoryId ?? 'none',
            title: category.categoryName,
            detail: `Ingresos ${price.format(category.revenue)} · Costo ${price.format(category.cost)}`,
            ...earned(category),
          }))}
        />
      </Section>
      <Footnote text="Margen en verde por encima de 30 %, en azul por encima de 15 %, en naranja por debajo y en rojo cuando hay pérdida." />
    </>
  );
}

export const profitability = defineReport<ProfitabilityReport>({
  slug: 'profitability',
  title: 'Análisis de rentabilidad',
  description: 'Rentabilidad por producto y categoría con identificación de mejores márgenes',
  read: (query) => unwrap(api.GET('/api/v1/reports/financial/profitability', { params: { query } })),
  excel: (query, signal) =>
    api.GET('/api/v1/reports/financial/profitability/export', { params: { query }, parseAs: 'arrayBuffer', signal }),
  isEmpty: ({ byProduct }) => byProduct.length === 0,
  Content,
});
