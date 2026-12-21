import { unwrap } from '@pos/api-client';
import type { InventoryRotationReport } from '@pos/dto-types';
import { StyleSheet, Text, View } from 'react-native';

import { api } from '@/features/session/app-session';
import { useColors, type SeriesColor } from '@/ui/theme';
import { Bars, ReportList, Section, Stat, Stats, type ListRow, type Tone } from '../blocks';
import { integer, percent } from '../format';
import { defineReport } from '../report-screen';
import { products } from './labels';

type RotationRow = InventoryRotationReport['data'][number];
type Classification = RotationRow['classification'];

const FASTEST_SHOWN = 10;

const CLASSES: Record<Classification, { name: string; color: SeriesColor; tone: Tone; meaning: string; advice: string }> = {
  A: { name: 'A - Rápida', color: 'green', tone: 'positive', meaning: 'A · Alta rotación (≥10x/año)', advice: 'Mantén stock adecuado' },
  B: { name: 'B - Media', color: 'orange', tone: 'warning', meaning: 'B · Rotación media (5-10x/año)', advice: 'Monitorea el stock' },
  C: { name: 'C - Lenta', color: 'red', tone: 'negative', meaning: 'C · Baja rotación (<5x/año)', advice: 'Reduce o evalúa' },
};

const rateFormat = new Intl.NumberFormat('es-CO', { minimumFractionDigits: 1, maximumFractionDigits: 2 });
const times = (rate: number) => `${rateFormat.format(rate)}x`;

const productRow = (row: RotationRow): ListRow => ({
  key: row.productId,
  title: row.productName,
  detail: [
    row.sku && `SKU: ${row.sku}`,
    `Stock: ${integer(row.currentStock)}`,
    `Vendidos: ${integer(row.totalSold)}`,
    row.category,
    row.brand,
  ]
    .filter(Boolean)
    .join(' · '),
  badge: { text: row.classification, label: CLASSES[row.classification].name, tone: CLASSES[row.classification].tone },
  value: times(row.rotationRate),
  note: `${integer(row.daysInInventory)} días`,
});

function Meanings() {
  const colors = useColors();
  return (
    <View>
      {Object.values(CLASSES).map(({ meaning, advice }) => (
        <View key={meaning} style={[styles.meaning, { borderColor: colors.border }]}>
          <Text style={[styles.text, styles.grow, { color: colors.text }]}>{meaning}</Text>
          <Text style={[styles.text, styles.advice, { color: colors.textMuted }]}>{advice}</Text>
        </View>
      ))}
    </View>
  );
}

function Content({ data: { summary, data } }: { data: InventoryRotationReport }) {
  const active = summary.fastMovingCount + summary.slowMovingCount;
  const listed = active + summary.noMovementCount;
  const fastest = data.filter((row) => row.rotationRate > 0).slice(0, FASTEST_SHOWN);
  const counts = (Object.keys(CLASSES) as Classification[])
    .map((key) => ({ key, total: data.filter((row) => row.classification === key).length }))
    .filter(({ total }) => total > 0);
  return (
    <>
      <Stats>
        <Stat wide label="Rotación promedio" value={`${times(summary.averageRotationRate)} al año`} />
        <Stat label="Productos rápidos (A)" value={products(summary.fastMovingCount)} tone="positive" />
        <Stat label="Productos lentos (B/C)" value={products(summary.slowMovingCount)} />
        <Stat wide label="Sin movimiento" value={products(summary.noMovementCount)} tone="negative" />
      </Stats>
      <Section title="Productos con mayor rotación" description="Los 10 productos con mayor tasa de rotación anual">
        {fastest.length > 0 ? (
          <Bars
            rows={fastest.map((row) => ({
              key: row.productId,
              label: row.productName,
              size: row.rotationRate,
              value: `${times(row.rotationRate)} al año`,
              color: 'green',
            }))}
          />
        ) : (
          <NoRotation />
        )}
      </Section>
      <Section title="Clasificación ABC" description="Distribución de productos por velocidad de rotación">
        <Bars
          rows={counts.map(({ key, total }) => ({
            key,
            label: CLASSES[key].name,
            size: total,
            value: products(total),
            color: CLASSES[key].color,
          }))}
        />
      </Section>
      <Section
        title="Productos por clasificación"
        description="Todos los productos ordenados por tasa de rotación"
        aside={products(data.length)}>
        <ReportList ranked={false} seeAll={(total) => `Ver los ${products(total)}`} rows={data.map(productRow)} />
      </Section>
      <Section title="Análisis ABC - interpretación">
        <Meanings />
      </Section>
      <Stats>
        <Stat label="Productos activos" value={integer(active)} note="Con ventas en el período" tone="positive" />
        <Stat label="Tasa de actividad" value={percent(listed > 0 ? (active / listed) * 100 : 0)} note="Productos con movimiento" />
        <Stat
          wide
          label="Optimización"
          value={products(summary.slowMovingCount + summary.noMovementCount)}
          note="Productos a revisar"
          tone="warning"
        />
      </Stats>
    </>
  );
}

function NoRotation() {
  const colors = useColors();
  return <Text style={[styles.text, { color: colors.textMuted }]}>No hay datos de rotación disponibles</Text>;
}

export const inventoryRotation = defineReport<InventoryRotationReport>({
  slug: 'inventory-rotation',
  title: 'Rotación de inventario',
  description: 'Análisis ABC de rotación de productos para optimizar tu inventario',
  period: { lastDays: 90 },
  store: false,
  read: (query) => unwrap(api.GET('/api/v1/reports/inventory/rotation', { params: { query } })),
  excel: (query, signal) =>
    api.GET('/api/v1/reports/inventory/rotation/export', { params: { query }, parseAs: 'arrayBuffer', signal }),
  isEmpty: ({ data }) => data.length === 0,
  Content,
});

const styles = StyleSheet.create({
  meaning: { flexDirection: 'row', gap: 12, paddingVertical: 10, borderTopWidth: 1 },
  text: { fontSize: 14, lineHeight: 20 },
  grow: { flex: 1 },
  advice: { flex: 1, textAlign: 'right' },
});
