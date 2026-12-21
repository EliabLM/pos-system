import { ApiClientError } from '@pos/api-client';
import type { Product } from '@pos/dto-types';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Notice } from '@/features/expenses/notice';
import { useKnownRole } from '@/features/session/app-session';
import { OFFLINE_MESSAGE } from '@/features/session/sign-in-error';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { BelowCostMark, lossOf } from './below-cost';
import { price } from './format';
import { STOCK_LABELS, stockLevel } from './stock';
import { FilterPicker, type Choice } from './filter-picker';
import { STATUS_LABELS, StatusPicker } from './status-picker';
import { PAGE_SIZE, useProducts, useSettled, type ProductStatus } from './use-products';
import type { TaxonomyKind } from './use-taxonomy';

export function ProductsScreen() {
  const colors = useColors();
  const owner = useKnownRole() === 'OWNER';
  const [typed, setTyped] = useState('');
  const search = useSettled(typed.trim());
  const [category, setCategory] = useState<Choice | null>(null);
  const [brand, setBrand] = useState<Choice | null>(null);
  const [picking, setPicking] = useState<TaxonomyKind | null>(null);
  const [status, setStatus] = useState<ProductStatus>('active');
  const [pickingStatus, setPickingStatus] = useState(false);
  const params = useLocalSearchParams<{ belowCost?: string }>();
  const belowCost = owner && params.belowCost === 'true';
  const products = useProducts({ search, status, categoryId: category?.id, brandId: brand?.id, belowCost });
  const items = products.data?.pages.flatMap((page) => page.data) ?? [];
  const setBelowCost = (on: boolean) => router.setParams({ belowCost: on ? 'true' : undefined });

  const failure = products.error instanceof ApiClientError ? products.error.message : OFFLINE_MESSAGE;

  return (
    <View style={[styles.fill, { backgroundColor: colors.page }]}>
      {owner && (
        <View style={styles.purchases}>
          <Button title="Compras pendientes" variant="outline" onPress={() => router.push({ pathname: '/purchases', params: { from: 'products' } })} />
        </View>
      )}

      <View style={styles.searchBar}>
        <TextInput
          accessibilityLabel="Buscar productos"
          autoCapitalize="none"
          autoCorrect={false}
          clearButtonMode="while-editing"
          placeholder="Buscar por nombre, SKU o código de barras"
          placeholderTextColor={colors.textMuted}
          returnKeyType="search"
          value={typed}
          onChangeText={setTyped}
          style={[styles.search, { borderColor: colors.border, backgroundColor: colors.card, color: colors.text }]}
        />
      </View>

      <View style={styles.filters}>
        <FilterChip label="Categoría" noun="categoría" choice={category} onPress={() => setPicking('category')} />
        <FilterChip label="Marca" noun="marca" choice={brand} onPress={() => setPicking('brand')} />
        {owner && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Filtrar por estado: ${STATUS_LABELS[status]}`}
            onPress={() => setPickingStatus(true)}
            style={[
              styles.chip,
              { borderColor: status === 'active' ? colors.border : colors.primary, backgroundColor: colors.card },
            ]}>
            <Text style={[styles.chipText, { color: colors.text }]}>{STATUS_LABELS[status]}</Text>
            <Text style={{ color: colors.textMuted }}>▾</Text>
          </Pressable>
        )}
        {owner && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Filtrar por precio bajo el costo"
            accessibilityState={{ selected: belowCost }}
            onPress={() => setBelowCost(!belowCost)}
            style={[
              styles.chip,
              {
                borderColor: belowCost ? colors.primary : colors.border,
                backgroundColor: belowCost ? colors.accentSoft : colors.card,
              },
            ]}>
            <Text style={{ color: belowCost ? colors.successText : colors.text }}>↘</Text>
            <Text style={[styles.chipText, { color: belowCost ? colors.successText : colors.text }, belowCost && styles.chipOn]}>
              Bajo el costo
            </Text>
          </Pressable>
        )}
        {(category || brand || status !== 'active') && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Quitar filtros"
            onPress={() => {
              setCategory(null);
              setBrand(null);
              setStatus('active');
            }}
            style={styles.clear}>
            <Text style={[styles.clearText, { color: colors.primary }]}>Quitar filtros</Text>
          </Pressable>
        )}
      </View>

      {belowCost && (
        <View style={styles.belowCost}>
          <Text style={[styles.belowCostText, { color: colors.textMuted }]}>
            {products.isSuccess && !products.hasNextPage
              ? `${items.length === 1 ? '1 producto' : `${items.length} productos`} con precio bajo el costo · los que más pierden primero`
              : 'Productos con precio bajo el costo · los que más pierden primero'}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Quitar el filtro Bajo el costo"
            onPress={() => setBelowCost(false)}
            style={[styles.remove, { borderColor: colors.border, backgroundColor: colors.card }]}>
            <Text style={[styles.clearText, { color: colors.primary }]}>Quitar</Text>
          </Pressable>
        </View>
      )}

      {picking && (
        <FilterPicker
          kind={picking}
          selected={picking === 'category' ? category : brand}
          onSelect={(choice) => {
            (picking === 'category' ? setCategory : setBrand)(choice);
            setPicking(null);
          }}
          onClose={() => setPicking(null)}
        />
      )}

      {pickingStatus && (
        <StatusPicker
          selected={status}
          onSelect={(next) => {
            setStatus(next);
            setPickingStatus(false);
          }}
          onClose={() => setPickingStatus(false)}
        />
      )}

      {products.isError && items.length > 0 && (
        <View style={styles.banner}>
          <Text accessibilityRole="alert" style={[styles.bannerText, { color: colors.destructive }]}>
            {failure}
          </Text>
          <Button
            title="Reintentar"
            loading={products.isFetching}
            onPress={() => void (products.isFetchNextPageError ? products.fetchNextPage() : products.refetch())}
          />
        </View>
      )}

      {products.isError && items.length === 0 ? (
        <View style={styles.message}>
          <Text accessibilityRole="alert" style={[styles.messageText, { color: colors.destructive }]}>
            {failure}
          </Text>
          <Button title="Reintentar" loading={products.isFetching} onPress={() => void products.refetch()} />
        </View>
      ) : (
        <FlatList
          accessibilityLabel="Lista de productos"
          data={items}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => <ProductRow product={item} />}
          contentContainerStyle={styles.list}
          initialNumToRender={PAGE_SIZE}
          keyboardShouldPersistTaps="handled"
          onEndReachedThreshold={0.5}
          onEndReached={() => {
            if (products.hasNextPage && !products.isFetchingNextPage && !products.isError) void products.fetchNextPage();
          }}
          refreshing={products.isRefetching && !products.isFetchingNextPage}
          onRefresh={() => void products.refetch()}
          ListEmptyComponent={
            products.isPending ? (
              <ActivityIndicator color={colors.primary} style={styles.loading} />
            ) : (
              <Text style={[styles.empty, { color: colors.textMuted }]}>
                {search
                  ? 'Sin resultados para la búsqueda'
                  : belowCost
                    ? 'Ningún producto tiene el precio bajo el costo'
                    : category || brand
                    ? 'No hay productos con estos filtros'
                    : status === 'inactive'
                      ? 'No hay productos desactivados'
                      : 'No hay productos'}
              </Text>
            )
          }
          ListFooterComponent={
            products.isFetchingNextPage ? <ActivityIndicator color={colors.primary} style={styles.loading} /> : undefined
          }
        />
      )}
      <Notice />
    </View>
  );
}

function FilterChip({
  label,
  noun,
  choice,
  onPress,
}: {
  label: string;
  noun: string;
  choice: Choice | null;
  onPress: () => void;
}) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={choice ? `Filtrar por ${noun}: ${choice.name}` : `Filtrar por ${noun}`}
      onPress={onPress}
      style={[
        styles.chip,
        { borderColor: choice ? colors.primary : colors.border, backgroundColor: colors.card },
      ]}>
      <Text numberOfLines={1} style={[styles.chipText, { color: colors.text }]}>
        {choice ? choice.name : label}
      </Text>
      <Text style={{ color: colors.textMuted }}>▾</Text>
    </Pressable>
  );
}

function ProductRow({ product }: { product: Product }) {
  const colors = useColors();
  const level = stockLevel(product);
  const mark = level === 'ok' ? null : STOCK_LABELS[level];
  const loss = lossOf(product);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[
        product.name,
        !product.isActive && 'Desactivado',
        loss !== null && `Bajo el costo, pierde ${price.format(loss)} por unidad`,
        mark,
      ]
        .filter(Boolean)
        .join(', ')}
      onPress={() => router.push({ pathname: '/products/[id]', params: { id: product.id } })}
      style={[styles.row, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <Thumbnail product={product} />
      <View style={styles.details}>
        <Text numberOfLines={2} style={[styles.name, { color: product.isActive ? colors.text : colors.textMuted }]}>
          {product.name}
        </Text>
        {product.sku && <Text numberOfLines={1} style={[styles.code, { color: colors.textMuted }]}>{product.sku}</Text>}
        <View style={styles.stockLine}>
          <Text style={[styles.stock, { color: colors.textMuted }]}>{`${product.currentStock} en stock`}</Text>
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
        </View>
        {loss !== null && (
          <>
            <BelowCostMark />
            <Text style={[styles.loss, { color: colors.textMuted }]}>{`Pierde ${price.format(loss)} por unidad`}</Text>
          </>
        )}
        {!product.isActive && (
          <Text style={[styles.badge, styles.inactive, { backgroundColor: colors.track, color: colors.text }]}>
            Desactivado
          </Text>
        )}
      </View>
      <Text style={[styles.price, { color: product.isActive ? colors.text : colors.textMuted }]}>{price.format(product.salePrice)}</Text>
    </Pressable>
  );
}

function Thumbnail({ product }: { product: Product }) {
  const colors = useColors();
  if (product.imageUrl) {
    return (
      <Image
        accessibilityLabel={`Foto de ${product.name}`}
        source={{ uri: product.imageUrl }}
        contentFit="cover"
        style={[styles.thumbnail, { backgroundColor: colors.page }]}
      />
    );
  }
  return (
    <View accessibilityLabel={`${product.name} sin foto`} style={[styles.thumbnail, styles.placeholder, { backgroundColor: colors.page }]}>
      <Text style={[styles.initial, { color: colors.textMuted }]}>{product.name.charAt(0).toUpperCase()}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  purchases: { paddingHorizontal: 16, paddingTop: 16 },
  searchBar: { padding: 16, paddingBottom: 8 },
  search: { minHeight: 44, borderWidth: 1, borderRadius: radius.control, paddingHorizontal: 12, fontSize: 16 },
  filters: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingBottom: 8 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: 180,
    minHeight: 36,
    borderWidth: 1,
    borderRadius: radius.control,
    paddingHorizontal: 12,
  },
  chipText: { fontSize: 14, flexShrink: 1 },
  chipOn: { fontWeight: '600' },
  belowCost: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingHorizontal: 16, paddingBottom: 8 },
  belowCostText: { flex: 1, fontSize: 13 },
  remove: { minHeight: 36, justifyContent: 'center', borderWidth: 1, borderRadius: radius.control, paddingHorizontal: 14 },
  loss: { fontSize: 12 },
  clear: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 4 },
  clearText: { fontSize: 14, fontWeight: '500' },
  list: { padding: 16, paddingTop: 8, gap: 8, flexGrow: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: radius.card, padding: 12 },
  thumbnail: { width: 48, height: 48, borderRadius: radius.control },
  placeholder: { alignItems: 'center', justifyContent: 'center' },
  initial: { fontSize: 18, fontWeight: '600' },
  details: { flex: 1, gap: 2 },
  name: { fontSize: 15, fontWeight: '500' },
  code: { fontSize: 12 },
  stockLine: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 2 },
  stock: { fontSize: 13 },
  badge: { fontSize: 12, fontWeight: '500', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 1, overflow: 'hidden' },
  inactive: { alignSelf: 'flex-start' },
  price: { fontSize: 15, fontWeight: '600' },
  loading: { padding: 24 },
  empty: { textAlign: 'center', padding: 24, fontSize: 14 },
  banner: { paddingHorizontal: 16, paddingBottom: 8, gap: 8 },
  bannerText: { fontSize: 14 },
  message: { padding: 24, gap: 16 },
  messageText: { fontSize: 14 },
});
