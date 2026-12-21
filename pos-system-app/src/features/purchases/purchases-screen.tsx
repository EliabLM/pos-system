import type { PurchaseSummary } from '@pos/dto-types';
import { router, Stack } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { OwnerOnly } from '@/features/audit/owner-only';
import { Notice } from '@/features/expenses/notice';
import { failureOf } from '@/features/shift/failure';
import { money } from '@/features/shift/format';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { purchaseDay, StatusBadge } from './status';
import { PAGE_SIZE, usePurchases, type PurchaseStatus } from './use-purchases';

const FILTERS: { label: string; status: PurchaseStatus | null; empty: string }[] = [
  { label: 'Pendientes', status: 'PENDING', empty: 'No hay compras pendientes' },
  { label: 'Recibidas', status: 'RECEIVED', empty: 'No hay compras recibidas' },
  { label: 'Canceladas', status: 'CANCELLED', empty: 'No hay compras canceladas' },
  { label: 'Todas', status: null, empty: 'No hay compras' },
];

export function PurchasesScreen() {
  return (
    <OwnerOnly>
      <PurchaseList />
    </OwnerOnly>
  );
}

function PurchaseList() {
  const colors = useColors();
  const [status, setStatus] = useState<PurchaseStatus | null>('PENDING');
  const purchases = usePurchases(status);
  const items = purchases.data?.pages.flatMap((page) => page.data) ?? [];

  const failed = purchases.error && (
    <View style={styles.message}>
      <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
        {failureOf(purchases.error)}
      </Text>
      <Button
        title="Reintentar"
        loading={purchases.isFetching}
        onPress={() => void (purchases.isFetchNextPageError ? purchases.fetchNextPage() : purchases.refetch())}
      />
    </View>
  );

  return (
    <View style={[styles.fill, { backgroundColor: colors.page }]}>
      <Stack.Screen options={{ headerRight: () => <NewLink /> }} />
      <FlatList
        accessibilityLabel="Compras"
        data={items}
        keyExtractor={(item) => item.id}
        renderItem={({ item, index }) => (
          <PurchaseRow purchase={item} first={index === 0} last={index === items.length - 1} />
        )}
        contentContainerStyle={styles.list}
        initialNumToRender={PAGE_SIZE}
        onEndReachedThreshold={0.5}
        onEndReached={() => {
          if (purchases.hasNextPage && !purchases.isFetchingNextPage && !purchases.isError) void purchases.fetchNextPage();
        }}
        refreshing={purchases.isRefetching && !purchases.isFetchingNextPage}
        onRefresh={() => void purchases.refetch()}
        ListHeaderComponent={
          <View>
            <View style={styles.filters}>
              {FILTERS.map((filter) => {
                const selected = filter.status === status;
                return (
                  <Pressable
                    key={filter.label}
                    accessibilityRole="button"
                    accessibilityLabel={filter.label}
                    accessibilityState={{ selected }}
                    onPress={() => setStatus(filter.status)}
                    style={[
                      styles.chip,
                      {
                        borderColor: selected ? colors.primary : colors.border,
                        backgroundColor: selected ? colors.accentSoft : colors.card,
                      },
                    ]}>
                    <Text style={[styles.chipText, { color: selected ? colors.successText : colors.text }]}>
                      {filter.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            {items.length > 0 && failed}
          </View>
        }
        ListEmptyComponent={
          purchases.isPending ? (
            <ActivityIndicator color={colors.primary} style={styles.message} />
          ) : (
            failed || (
              <Text style={[styles.empty, { color: colors.textMuted }]}>
                {FILTERS.find((filter) => filter.status === status)?.empty}
              </Text>
            )
          )
        }
        ListFooterComponent={
          purchases.isFetchingNextPage ? <ActivityIndicator color={colors.primary} style={styles.message} /> : undefined
        }
      />
      <Notice />
    </View>
  );
}

function NewLink() {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Nueva compra"
      onPress={() => router.push('/purchases/new')}
      style={styles.link}>
      <SymbolView name={{ ios: 'plus', android: 'add', web: 'add' }} tintColor={colors.primary} size={18} />
      <Text style={[styles.linkText, { color: colors.primary }]}>Nueva</Text>
    </Pressable>
  );
}

function PurchaseRow({ purchase, first, last }: { purchase: PurchaseSummary; first: boolean; last: boolean }) {
  const colors = useColors();
  const total = money.format(purchase.total);
  const products = purchase.itemCount === 1 ? '1 producto' : `${purchase.itemCount} productos`;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${purchase.supplier.name}, ${total}, ${purchase.purchaseNumber}`}
      onPress={() => router.push({ pathname: '/purchases/[id]', params: { id: purchase.id } })}
      style={[
        styles.row,
        { backgroundColor: colors.card, borderColor: colors.border },
        first && styles.first,
        last && styles.last,
      ]}>
      <View style={styles.line}>
        <Text style={[styles.strong, styles.shrink, { color: colors.text }]}>{purchase.supplier.name}</Text>
        <Text style={[styles.strong, { color: colors.text }]}>{total}</Text>
      </View>
      <View style={styles.line}>
        <Text style={[styles.small, styles.shrink, { color: colors.textMuted }]}>
          {purchase.purchaseNumber} · {purchaseDay(purchase.purchaseDate)} · {products}
        </Text>
        <StatusBadge status={purchase.status} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  list: { padding: 16, flexGrow: 1, width: '100%', maxWidth: 432, alignSelf: 'center' },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingBottom: 12 },
  chip: { minHeight: 40, justifyContent: 'center', borderWidth: 1, borderRadius: 20, paddingHorizontal: 14 },
  chipText: { fontSize: 14, fontWeight: '500' },
  link: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44, paddingHorizontal: 8 },
  linkText: { fontSize: 16 },
  row: { borderWidth: 1, borderBottomWidth: 0, padding: 12, gap: 4 },
  first: { borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card },
  last: { borderBottomWidth: 1, borderBottomLeftRadius: radius.card, borderBottomRightRadius: radius.card },
  line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  strong: { fontSize: 15, fontWeight: '600' },
  shrink: { flexShrink: 1 },
  small: { fontSize: 13 },
  message: { padding: 16, gap: 12 },
  empty: { textAlign: 'center', padding: 24, fontSize: 14 },
});
