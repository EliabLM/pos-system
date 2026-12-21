import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { price } from '@/features/products/format';
import { radius, useColors } from '@/ui/theme';
import { CardFailure } from './card-failure';
import { PeriodTabs } from './period-tabs';
import { TOP_DESCRIPTION, type Period } from './periods';
import { useTopProducts } from './use-dashboard';

export function TopProducts({ storeId, announced }: { storeId: string | null; announced: boolean }) {
  const colors = useColors();
  const [period, setPeriod] = useState<Period>('day');
  const top = useTopProducts(period, storeId);

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          Productos más vendidos
        </Text>
        <Text style={[styles.description, { color: colors.textMuted }]}>{TOP_DESCRIPTION[period]}</Text>
      </View>
      <PeriodTabs label="Periodo de los productos más vendidos" value={period} onChange={setPeriod} />
      <CardFailure query={top} announced={announced} />
      {top.data === undefined && !top.error && (
        <View accessibilityLabel="Cargando los productos más vendidos" style={[styles.loading, { backgroundColor: colors.border }]} />
      )}
      {top.data?.length === 0 && (
        <Text style={[styles.empty, { color: colors.textMuted }]}>Aún no se vendió ningún producto en este periodo.</Text>
      )}
      {top.data?.map((product, index) => (
        <View
          key={product.productId}
          accessible
          style={[styles.row, index > 0 && { borderTopWidth: 1, borderTopColor: colors.border }]}>
          <View style={[styles.rank, { backgroundColor: index < 3 ? colors.gold : colors.track }]}>
            <Text style={[styles.rankText, { color: index < 3 ? colors.goldText : colors.textMuted }]}>{index + 1}</Text>
          </View>
          <View style={styles.name}>
            <Text numberOfLines={2} style={[styles.productName, { color: colors.text }]}>
              {product.productName}
            </Text>
            {product.categoryName && <Text style={[styles.category, { color: colors.textMuted }]}>{product.categoryName}</Text>}
          </View>
          <View style={styles.figures}>
            <Text style={[styles.units, { color: colors.text }]}>
              {product.quantitySold === 1 ? '1 ud' : `${product.quantitySold} uds`}
            </Text>
            <Text style={[styles.revenue, { color: colors.textMuted }]}>{price.format(product.totalRevenue)}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: radius.card, padding: 16, gap: 12 },
  title: { fontSize: 18, fontWeight: '700' },
  description: { fontSize: 14, marginTop: 2 },
  loading: { height: 180, borderRadius: radius.control },
  empty: { fontSize: 14, paddingVertical: 24, textAlign: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  rank: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  rankText: { fontSize: 13, fontWeight: '700' },
  name: { flex: 1, gap: 2 },
  productName: { fontSize: 16 },
  category: { fontSize: 14 },
  figures: { alignItems: 'flex-end', gap: 2 },
  units: { fontSize: 16, fontWeight: '700', fontVariant: ['tabular-nums'] },
  revenue: { fontSize: 14, fontVariant: ['tabular-nums'] },
});
