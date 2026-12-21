import { unwrap } from '@pos/api-client';
import type { SalesBySellerReport } from '@pos/dto-types';

import { price } from '@/features/products/format';
import { api } from '@/features/session/app-session';
import { Bars, ReportList, Section, Stat, Stats } from '../blocks';
import { count, sumOf } from '../format';
import { defineReport } from '../report-screen';

const sellers = (total: number) => count(total, 'vendedor', 'vendedores');
const sales = (total: number) => count(total, 'venta', 'ventas');
const items = (total: number) => count(total, 'artículo', 'artículos');

function Content({ data: { data } }: { data: SalesBySellerReport }) {
  return (
    <>
      <Stats>
        <Stat label="Vendedores" value={sellers(data.length)} />
        <Stat label="Total ventas" value={sales(sumOf(data, (seller) => seller.salesCount))} />
        <Stat label="Ingresos totales" value={price.format(sumOf(data, (seller) => seller.totalRevenue))} />
        <Stat label="Artículos vendidos" value={items(sumOf(data, (seller) => seller.totalItems))} />
      </Stats>
      <Section title="Puesto de los vendedores por ingresos" description="Comparación del desempeño del equipo">
        <Bars
          rows={data.map((seller) => ({
            key: seller.sellerId,
            label: seller.sellerName,
            size: seller.totalRevenue,
            value: price.format(seller.totalRevenue),
            note: sales(seller.salesCount),
          }))}
        />
      </Section>
      <Section
        title="Detalle de vendedores"
        description="Métricas completas de desempeño por vendedor"
        aside={sellers(data.length)}>
        <ReportList
          rows={data.map((seller) => ({
            key: seller.sellerId,
            title: seller.sellerName,
            detail: `${sales(seller.salesCount)} · ${items(seller.totalItems)} · Ticket ${price.format(seller.averageTicket)}`,
            value: price.format(seller.totalRevenue),
          }))}
        />
      </Section>
    </>
  );
}

export const salesBySeller = defineReport<SalesBySellerReport>({
  slug: 'sales-by-seller',
  title: 'Ventas por vendedor',
  description: 'Desempeño de ventas y puesto de cada vendedor del equipo',
  read: (query) => unwrap(api.GET('/api/v1/reports/sales/by-seller', { params: { query } })),
  excel: (query, signal) =>
    api.GET('/api/v1/reports/sales/by-seller/export', { params: { query }, parseAs: 'arrayBuffer', signal }),
  isEmpty: ({ data }) => data.length === 0,
  Content,
});
