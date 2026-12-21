import { unwrap } from '@pos/api-client';
import type { CustomerSummaryReport, TopCustomersReport } from '@pos/dto-types';

import { price } from '@/features/products/format';
import { api } from '@/features/session/app-session';
import { shortMoney } from '@/ui/charts/scale';
import { Bars, ReportList, Section, Stat, Stats } from '../blocks';
import { count } from '../format';
import { defineReport } from '../report-screen';
import { customers, NoPurchases } from './shared';

interface TopData {
  summary: CustomerSummaryReport;
  top: TopCustomersReport['data'];
}

const twoDecimals = new Intl.NumberFormat('es-CO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const dayMonthYear = (day: string) => day.split('-').reverse().join('/');

function Content({ data: { summary, top } }: { data: TopData }) {
  return (
    <>
      <Stats>
        <Stat label="Total clientes" value={customers(summary.totalCustomers)} />
        <Stat label="Clientes activos" value={count(summary.activeCustomers, 'activo', 'activos')} />
        <Stat label="Valor promedio" value={price.format(summary.averagePurchaseValue)} />
        <Stat label="CLV" value={price.format(summary.customerLifetimeValue)} />
      </Stats>
      <Section title="Los 10 clientes con más ingresos" description="Clientes que generan mayores ingresos">
        {top.length > 0 ? (
          <Bars
            rows={top.slice(0, 10).map((customer) => ({
              key: customer.customerId,
              label: customer.customerName,
              size: customer.totalSpent,
              value: shortMoney(customer.totalSpent),
            }))}
          />
        ) : (
          <NoPurchases />
        )}
      </Section>
      {top.length > 0 && (
        <Section
          title="Detalle de clientes"
          description="Lista completa de clientes con métricas de compra"
          aside={customers(top.length)}>
          <ReportList
            seeAll={(total) => `Ver los ${customers(total)}`}
            rows={top.map((customer) => ({
              key: customer.customerId,
              title: customer.customerName,
              detail: [
                customer.email ?? 'N/A',
                count(customer.totalPurchases, 'compra', 'compras'),
                `${twoDecimals.format(customer.frequency)} /mes`,
                `Última ${dayMonthYear(customer.lastPurchaseDay)}`,
              ].join(' · '),
              value: price.format(customer.totalSpent),
              note: `Ticket ${price.format(customer.averageTicket)}`,
            }))}
          />
        </Section>
      )}
    </>
  );
}

export const topCustomers = defineReport<TopData>({
  slug: 'top-customers',
  title: 'Mejores clientes',
  description: 'Análisis de los mejores clientes por volumen de compras',
  read: async (query) => {
    const [summary, { data }] = await Promise.all([
      unwrap(api.GET('/api/v1/reports/customers/summary', { params: { query } })),
      unwrap(api.GET('/api/v1/reports/customers/top', { params: { query } })),
    ]);
    return { summary, top: data };
  },
  excel: (query, signal) =>
    api.GET('/api/v1/reports/customers/top/export', { params: { query }, parseAs: 'arrayBuffer', signal }),
  isEmpty: ({ summary }) => summary.totalCustomers === 0,
  Content,
});
