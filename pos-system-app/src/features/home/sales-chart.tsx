import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { price } from '@/features/products/format';
import { LineChart } from '@/ui/charts';
import { radius, useColors } from '@/ui/theme';
import { CardFailure } from './card-failure';
import { PeriodTabs } from './period-tabs';
import { SALES_CHART_NAME, SALES_DESCRIPTION, type Period } from './periods';
import { useSalesByPeriod } from './use-dashboard';

export function SalesChart({ storeId, announced }: { storeId: string | null; announced: boolean }) {
  const colors = useColors();
  const [period, setPeriod] = useState<Period>('day');
  const sales = useSalesByPeriod(period, storeId);
  const points = sales.data;
  const empty = points !== undefined && points.every((point) => point.value === 0);

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          Ventas
        </Text>
        <Text style={[styles.description, { color: colors.textMuted }]}>{SALES_DESCRIPTION[period]}</Text>
      </View>
      <PeriodTabs label="Periodo de la gráfica de ventas" value={period} onChange={setPeriod} />
      <CardFailure query={sales} announced={announced} />
      {points === undefined ? (
        !sales.error && (
          <View accessibilityLabel="Cargando la gráfica de ventas" style={[styles.loading, { backgroundColor: colors.border }]} />
        )
      ) : empty ? (
        <Text style={[styles.empty, { color: colors.textMuted }]}>Aún no hay ventas en este periodo.</Text>
      ) : (
        <LineChart
          points={points}
          formatValue={price.format}
          accessibilityLabel={`Gráfica de ventas ${SALES_CHART_NAME[period]}`}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: radius.card, padding: 16, gap: 12 },
  title: { fontSize: 18, fontWeight: '700' },
  description: { fontSize: 14, marginTop: 2 },
  loading: { height: 180, borderRadius: radius.control },
  empty: { fontSize: 14, paddingVertical: 24, textAlign: 'center' },
});
