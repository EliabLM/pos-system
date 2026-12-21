import type { PurchaseBelowCostProduct } from '@pos/dto-types';
import { useQueries } from '@tanstack/react-query';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { StyleSheet, Text, View } from 'react-native';

import { price } from '@/features/products/format';
import { fetchProduct } from '@/features/products/use-product';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';

export const headline = (count: number) =>
  count === 1
    ? '1 producto de esta compra quedó con el precio bajo el costo'
    : `${count} productos de esta compra quedaron con el precio bajo el costo`;

function useStillBelowCost(items: PurchaseBelowCostProduct[]) {
  const reads = useQueries({
    queries: items.map((item) => ({ queryKey: ['product', item.id], queryFn: () => fetchProduct(item.id) })),
  });
  return items.filter((_, index) => {
    const read = reads[index];
    return !read || read.isFetching || !read.data || read.data.lossPerUnit != null;
  });
}

export function ReceivedBelowCost({ items }: { items: PurchaseBelowCostProduct[] }) {
  const colors = useColors();
  const shown = useStillBelowCost(items);

  if (shown.length === 0) return null;
  return (
    <View style={[styles.card, { backgroundColor: colors.destructiveWash, borderColor: colors.destructiveSoft }]}>
      <View style={styles.head}>
        <SymbolView name={{ ios: 'arrow.down.right', android: 'trending_down', web: 'trending_down' }} tintColor={colors.down} size={20} />
        <Text accessibilityRole="header" style={[styles.headline, { color: colors.text }]}>
          {headline(shown.length)}
        </Text>
      </View>
      <Text style={{ color: colors.textMuted }}>
        Con el costo de esta compra, cada venta suya da pérdida. Sube el precio antes de vender.
      </Text>
      {shown.map((item) => (
        <BelowCostRow key={item.id} item={item} />
      ))}
    </View>
  );
}

function BelowCostRow({ item }: { item: PurchaseBelowCostProduct }) {
  const colors = useColors();
  const loss = price.format(item.lossPerUnit);
  const cost = `Costo promedio ${price.format(item.previousCost)} → ${price.format(item.costPrice)} · Precio ${price.format(item.salePrice)}`;
  return (
    <View style={[styles.row, { borderTopColor: colors.destructiveSoft }]}>
      <View
        accessible
        accessibilityLabel={`${item.name}, pierde ${loss} por unidad, costo promedio de ${price.format(item.previousCost)} a ${price.format(item.costPrice)}, precio ${price.format(item.salePrice)}`}
        style={styles.line}>
        <Text style={[styles.name, { color: colors.text }]}>{item.name}</Text>
        <Text style={[styles.loss, { color: colors.down }]}>{`-${loss} c/u`}</Text>
      </View>
      <Text style={[styles.cost, { color: colors.textMuted }]}>
        {cost}
      </Text>
      {item.alreadyBelowCost && (
        <Text style={[styles.cost, { color: colors.textMuted }]}>Ya estaba bajo el costo antes de esta compra.</Text>
      )}
      <Button
        title="Editar precio"
        accessibilityLabel={`Editar precio de ${item.name}`}
        variant="outline"
        onPress={() => router.push({ pathname: '/products/[id]', params: { id: item.id, editPrice: '1' } })}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: radius.card, padding: 16, gap: 10 },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  headline: { flex: 1, fontSize: 16, fontWeight: '700' },
  row: { borderTopWidth: 1, paddingTop: 12, gap: 6 },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  name: { fontSize: 15, fontWeight: '700', flex: 1 },
  loss: { fontSize: 15, fontWeight: '700' },
  cost: { fontSize: 13 },
});
