import { ApiClientError } from '@pos/api-client';
import type { Product } from '@pos/dto-types';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { useKnownRole } from '@/features/session/app-session';
import { OFFLINE_MESSAGE } from '@/features/session/sign-in-error';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { price } from './format';
import { STOCK_LABELS, stockLevel } from './stock';
import { FilterPicker, type Choice } from './filter-picker';
import { PAGE_SIZE, useProducts, useSettled } from './use-products';
import type { TaxonomyKind } from './use-taxonomy';

export function ProductsScreen() {
  const colors = useColors();
  const owner = useKnownRole() === 'OWNER';
  const [typed, setTyped] = useState('');
  const search = useSettled(typed.trim());
  const [category, setCategory] = useState<Choice | null>(null);
  const [brand, setBrand] = useState<Choice | null>(null);
  const [picking, setPicking] = useState<TaxonomyKind | null>(null);
  const products = useProducts({ search, categoryId: category?.id, brandId: brand?.id });
  const items = products.data?.pages.flatMap((page) => page.data) ?? [];

  // An answer of the API says why; anything else is the connection.
  const failure = products.error instanceof ApiClientError ? products.error.message : OFFLINE_MESSAGE;

  return (
    <View style={[styles.fill, { backgroundColor: colors.page }]}>
      {owner && (
        <View style={styles.purchases}>
          <Button title="Compras pendientes" variant="outline" onPress={() => router.push('/purchases')} />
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
        {(category || brand) && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Quitar filtros"
            onPress={() => {
              setCategory(null);
              setBrand(null);
            }}
            style={styles.clear}>
            <Text style={[styles.clearText, { color: colors.primary }]}>Quitar filtros</Text>
          </Pressable>
        )}
      </View>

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

      {products.isError && items.length > 0 && (
        // The list stays: only what failed (a refresh or the next page) is offered again.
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
                  : category || brand
                    ? 'No hay productos con estos filtros'
                    : 'No hay productos'}
              </Text>
            )
          }
          ListFooterComponent={
            products.isFetchingNextPage ? <ActivityIndicator color={colors.primary} style={styles.loading} /> : undefined
          }
        />
      )}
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

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={mark ? `${product.name}, ${mark}` : product.name}
      onPress={() => router.push({ pathname: '/products/[id]', params: { id: product.id } })}
      style={[styles.row, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <Thumbnail product={product} />
      <View style={styles.details}>
        <Text numberOfLines={2} style={[styles.name, { color: colors.text }]}>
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
      </View>
      <Text style={[styles.price, { color: colors.text }]}>{price.format(product.salePrice)}</Text>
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
  price: { fontSize: 15, fontWeight: '600' },
  loading: { padding: 24 },
  empty: { textAlign: 'center', padding: 24, fontSize: 14 },
  banner: { paddingHorizontal: 16, paddingBottom: 8, gap: 8 },
  bannerText: { fontSize: 14 },
  message: { padding: 24, gap: 16 },
  messageText: { fontSize: 14 },
});
