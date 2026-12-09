import { ApiClientError } from '@pos/api-client';
import type { ProductDetail } from '@pos/dto-types';
import { Image } from 'expo-image';
import { useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import { OFFLINE_MESSAGE } from '@/features/session/sign-in-error';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { price } from './format';
import { STOCK_LABELS, stockLevel } from './stock';
import { useProduct } from './use-product';

const EMPTY = '—';

export function ProductDetailScreen() {
  const colors = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const product = useProduct(id);

  if (product.isPending) {
    return (
      <View style={[styles.fill, styles.center, { backgroundColor: colors.page }]}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }
  if (product.isError) {
    // An answer of the API says why; anything else is the connection.
    const failure = product.error instanceof ApiClientError ? product.error.message : OFFLINE_MESSAGE;
    return (
      <View style={[styles.fill, styles.message, { backgroundColor: colors.page }]}>
        <Text accessibilityRole="alert" style={[styles.messageText, { color: colors.destructive }]}>
          {failure}
        </Text>
        <Button title="Reintentar" loading={product.isFetching} onPress={() => void product.refetch()} />
      </View>
    );
  }
  return <Detail product={product.data} />;
}

function Detail({ product }: { product: ProductDetail }) {
  const colors = useColors();
  const level = stockLevel(product);
  const mark = level === 'ok' ? null : STOCK_LABELS[level];

  return (
    <ScrollView style={{ backgroundColor: colors.page }} contentContainerStyle={styles.content}>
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

      <Text accessibilityRole="header" style={[styles.name, { color: colors.text }]}>
        {product.name}
      </Text>
      {product.description && <Text style={[styles.description, { color: colors.textMuted }]}>{product.description}</Text>}

      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Field label="Precio de venta" value={price.format(product.salePrice)} />
        {product.costPrice !== undefined && <Field label="Costo" value={price.format(product.costPrice)} />}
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
    </ScrollView>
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
