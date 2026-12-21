import { unwrap } from '@pos/api-client';
import type { InventoryValuationReport } from '@pos/dto-types';

import { price } from '@/features/products/format';
import { api } from '@/features/session/app-session';
import { shortMoney } from '@/ui/charts/scale';
import { Bars, ReportList, Section, Stat, Stats } from '../blocks';
import { count } from '../format';
import { defineReport } from '../report-screen';
import { distributionBars } from '../sales/distribution';
import { products, units } from './labels';

const CATEGORIES_COMPARED = 8;
const BRANDS_SHOWN = 10;
const PRODUCTS_SHOWN = 15;

const categories = (total: number) => count(total, 'categoría', 'categorías');

const ranked = (values: Record<string, number>) =>
  Object.entries(values)
    .map(([name, value]) => ({ name, value }))
    .sort((a, b) => b.value - a.value);

function Content({ data: { summary, data } }: { data: InventoryValuationReport }) {
  const byCategory = ranked(summary.valueByCategory);
  const byBrand = ranked(summary.valueByBrand).slice(0, BRANDS_SHOWN);
  const total = summary.totalInventoryValue;
  const [topCategory] = byCategory.slice(0, CATEGORIES_COMPARED);
  const [topBrand] = byBrand;
  return (
    <>
      <Stats>
        <Stat wide label="Valor total de inventario" value={price.format(total)} />
        <Stat label="Total productos" value={products(summary.totalProducts)} />
        <Stat label="Categorías" value={categories(byCategory.length)} />
        <Stat wide label="Marcas" value={count(Object.keys(summary.valueByBrand).length, 'marca', 'marcas')} />
      </Stats>
      <Section title="Distribución por categoría" description="Valor de inventario por categoría">
        <Bars
          rows={distributionBars(
            byCategory.map(({ name, value }) => ({ key: name, label: name, percentage: total > 0 ? (value / total) * 100 : 0 })),
            (hidden) => `Otras ${categories(hidden)}`,
          )}
        />
      </Section>
      <Section title="Valor por marca" description="Las 10 marcas con más valor de inventario">
        <Bars
          rows={byBrand.map(({ name, value }) => ({
            key: name,
            label: name,
            size: value,
            value: shortMoney(value),
            color: 'purple',
          }))}
        />
      </Section>
      <Section
        title="Productos con mayor valor en inventario"
        description="Los 15 productos de mayor valor total"
        aside={products(Math.min(data.length, PRODUCTS_SHOWN))}>
        <ReportList
          seeAll={(shown) => `Ver los ${products(shown)}`}
          rows={data.slice(0, PRODUCTS_SHOWN).map((product) => ({
            key: product.productId,
            title: product.productName,
            detail: [
              product.sku && `SKU: ${product.sku}`,
              `Stock: ${units(product.currentStock)}`,
              product.category,
              product.brand,
            ]
              .filter(Boolean)
              .join(' · '),
            value: price.format(product.totalValue),
            note: `Costo promedio\n${price.format(product.costPrice)}/unidad`,
          }))}
        />
      </Section>
      <Stats>
        <Stat
          wide
          label="Valor promedio por producto"
          value={price.format(summary.totalProducts > 0 ? total / summary.totalProducts : 0)}
          note="Valor promedio en inventario"
        />
        <Stat
          lines={2}
          label="Categoría con mayor valor"
          value={topCategory?.name ?? 'N/A'}
          note={price.format(topCategory?.value ?? 0)}
        />
        <Stat lines={2} label="Marca con mayor valor" value={topBrand?.name ?? 'N/A'} note={price.format(topBrand?.value ?? 0)} />
      </Stats>
    </>
  );
}

export const inventoryValuation = defineReport<InventoryValuationReport>({
  slug: 'inventory-valuation',
  title: 'Valoración de inventario',
  description: 'Valor del inventario al costo promedio, por categorías y marcas. Las cifras son del stock de hoy.',
  period: false,
  read: () => unwrap(api.GET('/api/v1/reports/inventory/valuation', { params: { query: {} } })),
  excel: (_query, signal) =>
    api.GET('/api/v1/reports/inventory/valuation/export', { params: { query: {} }, parseAs: 'arrayBuffer', signal }),
  isEmpty: ({ data }) => data.length === 0,
  Content,
});
