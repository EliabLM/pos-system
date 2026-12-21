import { unwrap } from '@pos/api-client';
import type { BusinessConfig, SalesByProductReport } from '@pos/dto-types';
import { useQuery } from '@tanstack/react-query';

import { price } from '@/features/products/format';
import { api } from '@/features/session/app-session';
import { shortMoney } from '@/ui/charts/scale';
import { Bars, ReportList, Section, Stat, Stats, toneOfProfit } from '../blocks';
import { count, percent, sumOf } from '../format';
import { defineReport } from '../report-screen';
import { marginBadge } from './margin-badge';

type ProductRow = SalesByProductReport['data'][number];
type BusinessType = BusinessConfig['businessType'];

const products = (total: number) => count(total, 'producto', 'productos');
const units = (quantity: number) => count(quantity, 'ud', 'uds');

const useBusinessType = () =>
  useQuery({
    queryKey: ['business-config', 'type'],
    queryFn: async () => (await unwrap(api.GET('/api/v1/business-config'))).businessType,
    staleTime: Infinity,
  }).data;

function traitsOf(product: ProductRow, businessType: BusinessType | undefined): (string | false | null)[] {
  if (businessType === 'liquor_store') {
    return [
      Boolean(product.volume) && `${product.volume} ml`,
      Boolean(product.alcoholGrade) && `${product.alcoholGrade} % alcohol`,
    ];
  }
  if (businessType === 'shoe_store') return [product.size && `Talla ${product.size}`, product.color && `Color ${product.color}`];
  return [];
}

function Content({ data: { data } }: { data: SalesByProductReport }) {
  const businessType = useBusinessType();
  const profit = sumOf(data, (product) => product.profit);
  return (
    <>
      <Stats>
        <Stat wide label="Productos vendidos" value={products(data.length)} />
        <Stat label="Ingresos totales" value={price.format(sumOf(data, (product) => product.revenue))} />
        <Stat label="Ganancia total" value={price.format(profit)} tone={toneOfProfit(profit)} />
      </Stats>
      <Section title="Los 3 productos con más ingresos">
        <ReportList
          rows={data.slice(0, 3).map((product) => ({
            key: product.productId,
            title: product.productName,
            detail: `Ganancia ${price.format(product.profit)} · Margen ${percent(product.profitMargin)}`,
            value: price.format(product.revenue),
            note: units(product.quantity),
          }))}
        />
      </Section>
      <Section title="Los 10 productos con más ingresos" description="Puesto de cada producto según sus ingresos">
        <Bars
          rows={data.slice(0, 10).map((product) => ({
            key: product.productId,
            label: product.productName,
            size: product.revenue,
            value: shortMoney(product.revenue),
          }))}
        />
      </Section>
      <Section
        title="Detalle de productos"
        description="Lista completa de productos vendidos en el período"
        aside={products(data.length)}>
        <ReportList
          seeAll={(total) => `Ver los ${products(total)}`}
          rows={data.map((product) => ({
            key: product.productId,
            title: product.productName,
            detail: [
              product.category ?? 'Sin categoría',
              product.unitMeasure,
              ...traitsOf(product, businessType),
              units(product.quantity),
            ]
              .filter(Boolean)
              .join(' · '),
            badge: marginBadge(product.profitMargin),
            value: price.format(product.revenue),
            note: `Ganancia ${price.format(product.profit)}`,
          }))}
        />
      </Section>
    </>
  );
}

export const salesByProduct = defineReport<SalesByProductReport>({
  slug: 'sales-by-product',
  title: 'Ventas por producto',
  description: 'Análisis de ventas agrupadas por producto con los más vendidos primero',
  read: (query) => unwrap(api.GET('/api/v1/reports/sales/by-product', { params: { query } })),
  excel: (query, signal) =>
    api.GET('/api/v1/reports/sales/by-product/export', { params: { query }, parseAs: 'arrayBuffer', signal }),
  isEmpty: ({ data }) => data.length === 0,
  Content,
});
