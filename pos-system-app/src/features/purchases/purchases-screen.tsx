import type { PurchaseSummary } from '@pos/dto-types';
import { router } from 'expo-router';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { failureOf } from '@/features/shift/failure';
import { dateTime, money } from '@/features/shift/format';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { PAGE_SIZE, usePendingPurchases } from './use-purchases';

/** The owner's compras waiting for the merchandise. Opening one receives it. */
export function PurchasesScreen() {
  const colors = useColors();
  const purchases = usePendingPurchases();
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
    <FlatList
      accessibilityLabel="Compras pendientes"
      style={{ backgroundColor: colors.page }}
      data={items}
      keyExtractor={(item) => item.id}
      renderItem={({ item }) => <PurchaseRow purchase={item} />}
      contentContainerStyle={styles.list}
      initialNumToRender={PAGE_SIZE}
      onEndReachedThreshold={0.5}
      onEndReached={() => {
        if (purchases.hasNextPage && !purchases.isFetchingNextPage && !purchases.isError) void purchases.fetchNextPage();
      }}
      refreshing={purchases.isRefetching && !purchases.isFetchingNextPage}
      onRefresh={() => void purchases.refetch()}
      // With compras on screen they stay, and the failure goes above them.
      ListHeaderComponent={items.length && failed ? failed : undefined}
      ListEmptyComponent={
        purchases.isPending ? (
          <ActivityIndicator color={colors.primary} style={styles.message} />
        ) : (
          failed || <Text style={[styles.empty, { color: colors.textMuted }]}>No hay compras pendientes</Text>
        )
      }
      ListFooterComponent={
        purchases.isFetchingNextPage ? <ActivityIndicator color={colors.primary} style={styles.message} /> : undefined
      }
    />
  );
}

function PurchaseRow({ purchase }: { purchase: PurchaseSummary }) {
  const colors = useColors();
  const total = money.format(purchase.total);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${purchase.supplier.name}, ${total}, ${purchase.purchaseNumber}`}
      onPress={() => router.push({ pathname: '/purchases/[id]', params: { id: purchase.id } })}
      style={[styles.row, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.line}>
        <Text style={[styles.strong, styles.shrink, { color: colors.text }]}>{purchase.supplier.name}</Text>
        <Text style={[styles.strong, { color: colors.text }]}>{total}</Text>
      </View>
      <Text style={[styles.small, { color: colors.textMuted }]}>
        {purchase.purchaseNumber} · {dateTime.format(new Date(purchase.purchaseDate))}
      </Text>
      <Text style={[styles.small, { color: colors.textMuted }]}>
        {purchase.itemCount === 1 ? '1 producto' : `${purchase.itemCount} productos`}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  list: { padding: 16, gap: 8, flexGrow: 1, width: '100%', maxWidth: 432, alignSelf: 'center' },
  row: { borderWidth: 1, borderRadius: radius.card, padding: 12, gap: 4 },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  strong: { fontSize: 15, fontWeight: '600' },
  shrink: { flexShrink: 1 },
  small: { fontSize: 13 },
  message: { padding: 16, gap: 12 },
  empty: { textAlign: 'center', padding: 24, fontSize: 14 },
});
