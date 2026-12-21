import { unwrap } from '@pos/api-client';
import type { CustomerSegmentsReport, CustomerSummaryReport } from '@pos/dto-types';

import { price } from '@/features/products/format';
import { api } from '@/features/session/app-session';
import { BarChart } from '@/ui/charts';
import type { SeriesColor } from '@/ui/theme';
import { Bars, ReportList, Section, Stat, Stats } from '../blocks';
import { percent, sumOf } from '../format';
import { defineReport } from '../report-screen';
import { customers, NoPurchases } from './shared';

interface SegmentsData {
  summary: CustomerSummaryReport;
  segments: CustomerSegmentsReport['data'];
}

const COLORS: readonly SeriesColor[] = ['purple', 'blue', 'green', 'gray'];

const detailOf = (total: number, average: number) => `${customers(total)} · Promedio ${price.format(average)}`;

function Content({ data: { summary, segments } }: { data: SegmentsData }) {
  const revenue = sumOf(segments, (segment) => segment.totalRevenue);
  const buyers = sumOf(segments, (segment) => segment.customerCount);
  return (
    <>
      <Stats>
        <Stat wide label="Clientes con compras" value={customers(summary.activeCustomers)} />
        <Stat label="Ingresos totales" value={price.format(revenue)} />
        <Stat label="Valor promedio" value={price.format(summary.averagePurchaseValue)} />
      </Stats>
      <Section title="Distribución de clientes" description="Cantidad de clientes por segmento">
        {segments.length > 0 ? (
          <Bars
            rows={segments.map((segment, index) => ({
              key: segment.segment,
              label: segment.segment,
              size: segment.customerCount,
              value: customers(segment.customerCount),
              color: COLORS[index],
            }))}
          />
        ) : (
          <NoPurchases />
        )}
      </Section>
      {segments.length > 0 && (
        <>
          <Section title="Ingresos por segmento" description="Comparación de ingresos entre segmentos">
            <BarChart
              labels={segments.map((segment) => segment.segment)}
              series={[{ name: 'Ingresos', color: 'blue', values: segments.map((segment) => segment.totalRevenue) }]}
              formatValue={price.format}
              accessibilityLabel="Gráfica de los ingresos por segmento"
            />
          </Section>
          <Section title="Detalle de segmentos" description="Métricas detalladas por segmento de clientes">
            <ReportList
              ranked={false}
              rows={[
                ...segments.map((segment) => ({
                  key: segment.segment,
                  title: segment.segment,
                  detail: detailOf(segment.customerCount, segment.averageSpent),
                  value: price.format(segment.totalRevenue),
                  note: `${percent(segment.percentage)} de ingresos`,
                })),
                {
                  key: 'total',
                  title: 'Total',
                  detail: detailOf(buyers, buyers > 0 ? revenue / buyers : 0),
                  value: price.format(revenue),
                  note: '100 % de ingresos',
                },
              ]}
            />
          </Section>
        </>
      )}
    </>
  );
}

export const customerSegments = defineReport<SegmentsData>({
  slug: 'customer-segments',
  title: 'Segmentos de clientes',
  description: 'Clasificación de clientes por nivel de gasto (VIP, Premium, Regular, Ocasional)',
  read: async (query) => {
    const [summary, { data }] = await Promise.all([
      unwrap(api.GET('/api/v1/reports/customers/summary', { params: { query } })),
      unwrap(api.GET('/api/v1/reports/customers/segments', { params: { query } })),
    ]);
    return { summary, segments: data };
  },
  excel: (query, signal) =>
    api.GET('/api/v1/reports/customers/segments/export', { params: { query }, parseAs: 'arrayBuffer', signal }),
  isEmpty: ({ summary }) => summary.totalCustomers === 0,
  Content,
});
