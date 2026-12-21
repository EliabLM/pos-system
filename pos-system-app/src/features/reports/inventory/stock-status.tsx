import { unwrap } from '@pos/api-client';
import type { StockStatusReport } from '@pos/dto-types';

import { price } from '@/features/products/format';
import { api } from '@/features/session/app-session';
import { shortMoney } from '@/ui/charts/scale';
import { Bars, ReportList, Section, Stat, Stats, type ListRow } from '../blocks';
import { integer, sumOf } from '../format';
import { defineReport } from '../report-screen';
import { NO_CATEGORY, products } from './labels';

type StockRow = StockStatusReport['data'][number];

const CATEGORIES_SHOWN = 10;

function valueByCategory(rows: readonly StockRow[]) {
  const groups = new Map<string, StockRow[]>();
  for (const row of rows) {
    const name = row.category || NO_CATEGORY;
    groups.set(name, [...(groups.get(name) ?? []), row]);
  }
  return [...groups]
    .map(([name, group]) => ({ name, value: sumOf(group, (row) => row.stockValue) }))
    .sort((a, b) => b.value - a.value)
    .slice(0, CATEGORIES_SHOWN);
}

const alertRow = (row: StockRow): ListRow => ({
  key: row.productId,
  title: row.productName,
  detail: [row.sku && `SKU: ${row.sku}`, row.unitMeasure, `Stock: ${row.currentStock} / Min: ${row.minStock}`]
    .filter(Boolean)
    .join(' · '),
  badge:
    row.status === 'OUT'
      ? { text: 'Agotado', label: 'Agotado', tone: 'negative' }
      : { text: 'Bajo stock', label: 'Bajo stock', tone: 'warning' },
});

function Content({ data: { summary, data, alerts } }: { data: StockStatusReport }) {
  const attention = summary.lowStockCount + summary.outOfStockCount;
  return (
    <>
      <Stats>
        <Stat label="Total productos" value={products(summary.totalProducts)} />
        <Stat label="Con bajo stock" value={products(summary.lowStockCount)} tone="warning" />
        <Stat label="Agotados" value={products(summary.outOfStockCount)} tone="negative" />
        <Stat label="Valor total de inventario" value={price.format(summary.totalStockValue)} />
      </Stats>
      <Section title="Valor de inventario por categoría" description="Las 10 categorías con mayor valor en inventario">
        <Bars
          rows={valueByCategory(data).map(({ name, value }) => ({
            key: name,
            label: name,
            size: value,
            value: shortMoney(value),
          }))}
        />
      </Section>
      {alerts.length > 0 && (
        <Section
          title="Alertas de inventario"
          description="Productos que requieren atención inmediata"
          aside={products(alerts.length)}>
          <ReportList ranked={false} seeAll={(total) => `Ver las ${integer(total)} alertas`} rows={alerts.map(alertRow)} />
        </Section>
      )}
      <Stats>
        <Stat label="Stock promedio" value={integer(summary.averageStockLevel)} note="Unidades por producto" />
        <Stat
          label="En buen estado"
          value={products(summary.totalProducts - attention)}
          note="Con stock adecuado"
          tone="positive"
        />
        <Stat wide label="Atención requerida" value={products(attention)} note="Bajo stock o agotado" tone="warning" />
      </Stats>
    </>
  );
}

export const inventoryStockStatus = defineReport<StockStatusReport>({
  slug: 'inventory-stock-status',
  title: 'Estado de inventario',
  description: 'Alertas y valor del inventario. Las cifras son del stock de hoy.',
  period: false,
  read: () => unwrap(api.GET('/api/v1/reports/inventory/stock-status', { params: { query: {} } })),
  excel: (_query, signal) =>
    api.GET('/api/v1/reports/inventory/stock-status/export', { params: { query: {} }, parseAs: 'arrayBuffer', signal }),
  isEmpty: ({ data }) => data.length === 0,
  Content,
});
