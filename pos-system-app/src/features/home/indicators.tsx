import type { DashboardKpis } from '@pos/dto-types';
import { StyleSheet, Text, View } from 'react-native';

import { price } from '@/features/products/format';
import { radius, useColors } from '@/ui/theme';

interface Trend {
  text: string;
  direction: 'up' | 'down' | 'none';
}

const note = (text: string): Trend => ({ text, direction: 'none' });

/** How an indicator moved against yesterday, in words. */
function trendOf(change: number): Trend {
  const percent = Math.round(Math.abs(change));
  if (percent === 0) return note('Igual que ayer');
  return change > 0
    ? { text: `↑ ${percent} % más que ayer`, direction: 'up' }
    : { text: `↓ ${percent} % menos que ayer`, direction: 'down' };
}

/** Without sales one of the two days there is nothing to compare: it says so instead of a percentage. */
function trends({ today, yesterday, change }: DashboardKpis) {
  if (today.salesCount === 0) {
    return {
      revenue: note('Aún no hay ventas hoy'),
      salesCount: note(`Ayer: ${yesterday.salesCount}`),
      averageTicket: note('Sin ventas hoy'),
    };
  }
  if (yesterday.salesCount === 0) {
    const none = note('Ayer no hubo ventas');
    return { revenue: none, salesCount: none, averageTicket: none };
  }
  return {
    revenue: trendOf(change.revenue),
    salesCount: trendOf(change.salesCount),
    averageTicket: trendOf(change.averageTicket),
  };
}

/** Ventas del día, número de ventas and ticket promedio. */
export function Indicators({ kpis }: { kpis: DashboardKpis }) {
  const { today } = kpis;
  const trend = trends(kpis);
  return (
    <>
      <Indicator large label="Hoy · Ventas del día" value={price.format(today.revenue)} trend={trend.revenue} />
      <View style={styles.pair}>
        <Indicator label="Número de ventas" value={String(today.salesCount)} trend={trend.salesCount} />
        <Indicator
          label="Ticket promedio"
          value={today.salesCount === 0 ? '—' : price.format(today.averageTicket)}
          trend={trend.averageTicket}
        />
      </View>
    </>
  );
}

function Indicator({ label, value, trend, large = false }: { label: string; value: string; trend: Trend; large?: boolean }) {
  const colors = useColors();
  const color = { up: colors.text, down: colors.down, none: colors.textMuted }[trend.direction];
  return (
    <View style={[styles.card, !large && styles.half, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <Text style={[styles.label, { color: colors.textMuted }]}>{label}</Text>
      <Text style={[large ? styles.largeValue : styles.value, { color: colors.text }]}>{value}</Text>
      <Text style={[styles.trend, { color }]}>{trend.text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pair: { flexDirection: 'row', gap: 12 },
  card: { borderWidth: 1, borderRadius: radius.card, padding: 14, gap: 4 },
  half: { flex: 1 },
  label: { fontSize: 13 },
  largeValue: { fontSize: 30, fontWeight: '700', fontVariant: ['tabular-nums'] },
  value: { fontSize: 20, fontWeight: '700', fontVariant: ['tabular-nums'] },
  trend: { fontSize: 13 },
});
