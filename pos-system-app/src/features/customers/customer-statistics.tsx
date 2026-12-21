import { formatDistanceToNow } from 'date-fns';
import { es } from 'date-fns/locale';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { money } from '@/features/shift/format';
import { radius, useColors } from '@/ui/theme';
import { DetailCard } from './detail-card';
import { ReadFailure } from './read-failure';
import { useCustomerStatistics } from './use-customer';

export const since = (date: string) => formatDistanceToNow(new Date(date), { addSuffix: true, locale: es });

export function CustomerStatisticsSection({ customerId }: { customerId: string }) {
  const colors = useColors();
  const statistics = useCustomerStatistics(customerId);
  const figures = statistics.data;

  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.textMuted }]}>
        Estadísticas de compras
      </Text>
      {statistics.isPending && <ActivityIndicator color={colors.primary} />}
      {statistics.isError && (
        <DetailCard>
          <ReadFailure read={statistics} />
        </DetailCard>
      )}
      {figures && (
        <View style={styles.grid}>
          <Figure label="Total compras" value={String(figures.totalPurchases)} />
          <Figure label="Total gastado" value={money.format(figures.totalSpent)} />
          <Figure label="Compra promedio" value={money.format(figures.averagePurchase)} />
          <Figure
            label="Última compra"
            value={figures.lastPurchaseDate ? since(figures.lastPurchaseDate) : 'Sin compras'}
          />
        </View>
      )}
    </View>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  const colors = useColors();
  return (
    <View
      accessible
      accessibilityLabel={`${label}: ${value}`}
      style={[styles.figure, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <Text style={[styles.label, { color: colors.textMuted }]}>{label}</Text>
      <Text style={[styles.value, { color: colors.text }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 8 },
  title: { fontSize: 13, fontWeight: '600' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  figure: { flexGrow: 1, flexBasis: '45%', borderWidth: 1, borderRadius: radius.card, padding: 14, gap: 6 },
  label: { fontSize: 13 },
  value: { fontSize: 18, fontWeight: '700' },
});
