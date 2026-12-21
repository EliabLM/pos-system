import { unwrap } from '@pos/api-client';
import type { SalesReport } from '@pos/dto-types';

import { price } from '@/features/products/format';
import { api } from '@/features/session/app-session';
import { Stat, Stats, toneOfProfit } from '../blocks';
import { count, integer, percent } from '../format';
import { defineReport } from '../report-screen';

export const salesDetailed = defineReport<SalesReport>({
  slug: 'sales-detailed',
  title: 'Ventas detalladas',
  description: 'Análisis completo de ventas con tendencias y métricas clave',
  read: (query) => unwrap(api.GET('/api/v1/reports/sales/detailed', { params: { query } })),
  excel: (query, signal) =>
    api.GET('/api/v1/reports/sales/detailed/export', { params: { query }, parseAs: 'arrayBuffer', signal }),
  isEmpty: ({ data }) => data.length === 0,
  Content: ({ data: { summary } }) => (
    <>
      <Stats>
        <Stat label="Total ventas" value={count(summary.totalSales, 'venta', 'ventas')} />
        <Stat label="Ingresos totales" value={price.format(summary.totalRevenue)} />
        <Stat label="Ganancia neta" value={price.format(summary.totalProfit)} tone={toneOfProfit(summary.totalProfit)} />
        <Stat label="Ticket promedio" value={price.format(summary.averageTicket)} />
      </Stats>
      <Stats>
        <Stat label="Margen de ganancia" value={percent(summary.profitMargin)} note="Promedio del período" />
        <Stat label="Artículos vendidos" value={integer(summary.totalItems)} note="Unidades totales" />
        <Stat label="Costo total" value={price.format(summary.totalCost)} note="Costo de mercancía vendida" />
      </Stats>
    </>
  ),
});
