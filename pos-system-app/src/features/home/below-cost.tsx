import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { price } from '@/features/products/format';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { CardFailure } from './card-failure';
import type { useBelowCost } from './use-dashboard';

const SHOWN = 5;

export function BelowCost({ query, announced }: { query: ReturnType<typeof useBelowCost>; announced: boolean }) {
  const colors = useColors();
  const products = (query.data?.products ?? []).flatMap((product) =>
    typeof product.lossPerUnit === 'number' && product.costPrice !== undefined
      ? [{ ...product, costPrice: product.costPrice, lossPerUnit: product.lossPerUnit }]
      : [],
  );
  const complete = query.data?.complete ?? true;

  if (query.error) return <CardFailure query={query} announced={announced} />;
  if (products.length === 0) return null;

  const description = !complete
    ? 'Hay productos que dan pérdida en cada venta'
    : products.length === 1
      ? '1 producto da pérdida en cada venta'
      : `${products.length} productos dan pérdida en cada venta`;

  return (
    <View style={[styles.card, { backgroundColor: colors.destructiveWash, borderColor: colors.destructive }]}>
      <View style={styles.heading}>
        <View style={styles.headingText}>
          <View style={styles.titleLine}>
            <Text accessibilityElementsHidden style={[styles.title, { color: colors.down }]}>
              ↘
            </Text>
            <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
              Precio bajo el costo
            </Text>
          </View>
          <Text style={[styles.description, { color: colors.textMuted }]}>{description}</Text>
        </View>
        {complete && <Text style={[styles.count, { color: colors.textMuted }]}>{products.length}</Text>}
      </View>
      {products.slice(0, SHOWN).map((product) => (
        <Pressable
          key={product.id}
          accessibilityRole="button"
          accessibilityLabel={`${product.name}, Bajo el costo, pierde ${price.format(product.lossPerUnit)} por unidad`}
          onPress={() => router.push({ pathname: '/products/[id]', params: { id: product.id, from: 'home' } })}
          style={[styles.row, { borderColor: colors.border }]}>
          <View style={styles.details}>
            <Text numberOfLines={2} style={[styles.name, { color: colors.text }]}>
              {product.name}
            </Text>
            <Text style={[styles.prices, { color: colors.textMuted }]}>
              {`Costo ${price.format(product.costPrice)} · Precio ${price.format(product.salePrice)}`}
            </Text>
          </View>
          <View style={styles.loss}>
            <Text style={[styles.lossAmount, { color: colors.down }]}>{`-${price.format(product.lossPerUnit)}`}</Text>
            <Text style={[styles.prices, { color: colors.textMuted }]}>por unidad</Text>
          </View>
          <Text style={[styles.chevron, { color: colors.textMuted }]}>›</Text>
        </Pressable>
      ))}
      <Button
        title={complete ? `Ver todos (${products.length})` : 'Ver todos'}
        variant="outline"
        onPress={() => router.navigate({ pathname: '/products', params: { belowCost: 'true' } })}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: radius.card, padding: 12, gap: 8 },
  heading: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8, paddingHorizontal: 4 },
  headingText: { flex: 1, gap: 2 },
  titleLine: { flexDirection: 'row', gap: 6 },
  title: { fontSize: 16, fontWeight: '600' },
  description: { fontSize: 13 },
  count: { fontSize: 13 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, borderTopWidth: 1, paddingVertical: 10, paddingHorizontal: 4 },
  details: { flex: 1, gap: 2 },
  name: { fontSize: 15, fontWeight: '500' },
  prices: { fontSize: 13, fontVariant: ['tabular-nums'] },
  loss: { alignItems: 'flex-end' },
  lossAmount: { fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  chevron: { fontSize: 22 },
});
