import { unwrap } from '@pos/api-client';
import type { SalesReport } from '@pos/dto-types';

import { price } from '@/features/products/format';
import { api } from '@/features/session/app-session';
import { LineChart } from '@/ui/charts';
import { Section, Stat, Stats, toneOfProfit } from '../blocks';
import { count, integer, percent } from '../format';
import { shortDay } from '../report-range';
import { defineReport } from '../report-screen';

export const salesDetailed = defineReport<SalesReport>({
  slug: 'sales-detailed',
  title: 'Ventas detalladas',
  description: 'Análisis completo de ventas con tendencias y métricas clave',
  read: (query) => unwrap(api.GET('/api/v1/reports/sales/detailed', { params: { query } })),
  excel: (query, signal) =>
    api.GET('/api/v1/reports/sales/detailed/export', { params: { query }, parseAs: 'arrayBuffer', signal }),
  isEmpty: ({ data }) => data.length === 0,
  Content: ({ data: { summary, data } }) => (
    <>
      <Stats>
        <Stat label="Total ventas" value={count(summary.totalSales, 'venta', 'ventas')} />
        <Stat label="Ingresos totales" value={price.format(summary.totalRevenue)} />
        <Stat label="Ganancia neta" value={price.format(summary.totalProfit)} tone={toneOfProfit(summary.totalProfit)} />
        <Stat label="Ticket promedio" value={price.format(summary.averageTicket)} />
      </Stats>
      <Section title="Tendencia de ventas" description="Evolución de ingresos y ganancias en el período seleccionado">
        <LineChart
          labels={data.map((day) => shortDay(day.period))}
          series={[
            { name: 'Ingresos', color: 'blue', values: data.map((day) => day.revenue) },
            { name: 'Ganancia', color: 'green', values: data.map((day) => day.profit) },
          ]}
          formatValue={price.format}
          accessibilityLabel="Gráfica de la tendencia de ventas"
        />
      </Section>
      <Stats>
        <Stat label="Margen de ganancia" value={percent(summary.profitMargin)} note="Promedio del período" />
        <Stat label="Artículos vendidos" value={integer(summary.totalItems)} note="Unidades totales" />
        <Stat label="Costo total" value={price.format(summary.totalCost)} note="Costo de mercancía vendida" />
      </Stats>
    </>
  ),
});
