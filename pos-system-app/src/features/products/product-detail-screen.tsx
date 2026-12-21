import type { ProductDetail } from '@pos/dto-types';
import { Image } from 'expo-image';
import { useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Notice } from '@/features/expenses/notice';
import { RegisterShortcuts } from '@/features/inventory/register-shortcuts';
import { useKnownRole } from '@/features/session/app-session';
import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { BelowCostMark, BelowCostNotice, lossOf } from './below-cost';
import { price } from './format';
import { PhotoEditor } from './photo-editor';
import { PriceEditor } from './price-editor';
import { InactiveBanner, ProductStatusActions } from './product-status';
import { STOCK_LABELS, stockLevel } from './stock';
import { useProduct } from './use-product';

const EMPTY = '—';

export function ProductDetailScreen() {
  const colors = useColors();
  const { id, editPrice } = useLocalSearchParams<{ id: string; editPrice?: string }>();
  const product = useProduct(id);

  if (product.isPending) {
    return (
      <View style={[styles.fill, styles.center, { backgroundColor: colors.page }]}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }
  const failure = product.isError && (
    <>
      <Text accessibilityRole="alert" style={[styles.messageText, { color: colors.destructive }]}>
        {failureOf(product.error)}
      </Text>
      <Button title="Reintentar" loading={product.isFetching} onPress={() => void product.refetch()} />
    </>
  );
  if (!product.data) {
    return <View style={[styles.fill, styles.message, { backgroundColor: colors.page }]}>{failure}</View>;
  }
  return <Detail product={product.data} notice={failure} editPrice={editPrice === '1'} />;
}

function Detail({ product, notice, editPrice }: { product: ProductDetail; notice: React.ReactNode; editPrice: boolean }) {
  const colors = useColors();
  const owner = useKnownRole() === 'OWNER';
  const level = stockLevel(product);
  const mark = level === 'ok' ? null : STOCK_LABELS[level];
  const loss = lossOf(product);
  const cost = product.costPrice;

  return (
    <View style={[styles.fill, { backgroundColor: colors.page }]}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled">
        {notice}
        {!product.isActive && <InactiveBanner />}
        {product.imageUrl ? (
          <Image
            accessibilityLabel={`Foto de ${product.name}`}
            source={{ uri: product.imageUrl }}
            contentFit="cover"
            style={[styles.image, { backgroundColor: colors.card }]}
          />
        ) : (
          <View
            accessibilityLabel={`${product.name} sin foto`}
            style={[styles.image, styles.placeholder, { backgroundColor: colors.card }]}>
            <Text style={[styles.initial, { color: colors.textMuted }]}>{product.name.charAt(0).toUpperCase()}</Text>
          </View>
        )}
        {owner && <PhotoEditor product={product} />}

        <Text accessibilityRole="header" style={[styles.name, { color: colors.text }]}>
          {product.name}
        </Text>
        {loss !== null && <BelowCostMark />}
        {product.description && <Text style={[styles.description, { color: colors.textMuted }]}>{product.description}</Text>}

        {loss !== null && cost !== undefined && <BelowCostNotice loss={loss} salePrice={product.salePrice} costPrice={cost} />}

        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Field label="Precio de venta" value={price.format(product.salePrice)} />
          {cost !== undefined && <Field label="Costo promedio" value={price.format(cost)} />}
          {cost !== undefined && cost > 0 && <MarginField cost={cost} sale={product.salePrice} />}
          <Field label="Stock" value={String(product.currentStock)}>
            {mark && (
              <Text
                style={[
                  styles.badge,
                  level === 'out'
                    ? { backgroundColor: colors.destructive, color: colors.destructiveText }
                    : { backgroundColor: colors.warning, color: colors.warningText },
                ]}>
                {mark}
              </Text>
            )}
          </Field>
          <Field label="Stock mínimo" value={String(product.minStock)} />
        </View>
        {owner && <RegisterShortcuts productId={product.id} />}
        {owner && <PriceEditor product={product} startOpen={editPrice} />}

        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Field label="Categoría" value={product.category?.name ?? EMPTY} />
          <Field label="Marca" value={product.brand?.name ?? EMPTY} />
          <Field
            label="Unidad"
            value={product.unitMeasure ? `${product.unitMeasure.name} (${product.unitMeasure.abbreviation})` : EMPTY}
          />
          <Field label="SKU" value={product.sku ?? EMPTY} />
          <Field label="Código de barras" value={product.barcode ?? EMPTY} />
        </View>
        {owner && <ProductStatusActions product={product} />}
      </ScrollView>
      <Notice />
    </View>
  );
}

const percent = new Intl.NumberFormat('es-CO', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function MarginField({ cost, sale }: { cost: number; sale: number }) {
  const colors = useColors();
  const profit = Math.round((sale - cost) * 100) / 100;
  const shown = `${profit < 0 ? '-' : ''}${price.format(Math.abs(profit))} (${percent.format((profit / cost) * 100)} %)`;
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: colors.textMuted }]}>Margen por unidad</Text>
      <Text style={[styles.valueText, { color: profit < 0 ? colors.down : profit > 0 ? colors.successText : colors.text }]}>
        {shown}
      </Text>
    </View>
  );
}

function Field({ label, value, children }: { label: string; value: string; children?: React.ReactNode }) {
  const colors = useColors();
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: colors.textMuted }]}>{label}</Text>
      <View style={styles.value}>
        {children}
        <Text style={[styles.valueText, { color: colors.text }]}>{value}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center' },
  message: { padding: 24, gap: 16 },
  messageText: { fontSize: 14 },
  content: { padding: 16, gap: 12 },
  image: { width: '100%', height: 220, borderRadius: radius.card },
  placeholder: { alignItems: 'center', justifyContent: 'center' },
  initial: { fontSize: 48, fontWeight: '600' },
  name: { fontSize: 20, fontWeight: '600' },
  description: { fontSize: 14 },
  card: { borderWidth: 1, borderRadius: radius.card, paddingHorizontal: 12, paddingVertical: 4 },
  field: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, paddingVertical: 8 },
  label: { fontSize: 14 },
  value: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  valueText: { fontSize: 15, fontWeight: '500', flexShrink: 1, textAlign: 'right' },
  badge: { fontSize: 12, fontWeight: '500', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 1, overflow: 'hidden' },
});
