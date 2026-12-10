import type { PendingSale } from '@pos/dto-types';
import { router } from 'expo-router';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { failureOf } from '@/features/shift/failure';
import { dateTime, money } from '@/features/shift/format';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { missingText } from './format';
import { useSalesToApprove } from './use-pending-sales';

/**
 * The owner's «Ventas por aprobar»: each sale waiting, with who asked, the
 * store, the products, what is missing and the total. Opening one approves or
 * rejects it.
 */
export function SalesToApproveScreen() {
  const colors = useColors();
  const sales = useSalesToApprove();

  const failed = sales.error && (
    <View style={styles.message}>
      <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
        {failureOf(sales.error)}
      </Text>
      <Button title="Reintentar" loading={sales.isFetching} onPress={() => void sales.refetch()} />
    </View>
  );

  return (
    <FlatList
      accessibilityLabel="Ventas por aprobar"
      style={{ backgroundColor: colors.page }}
      data={sales.data ?? []}
      keyExtractor={(item) => item.id}
      renderItem={({ item }) => <ToApproveRow sale={item} />}
      contentContainerStyle={styles.list}
      refreshing={sales.isRefetching}
      onRefresh={() => void sales.refetch()}
      // With sales on screen they stay, and the failure goes above them.
      ListHeaderComponent={sales.data?.length && failed ? failed : undefined}
      ListEmptyComponent={
        sales.isPending ? (
          <ActivityIndicator color={colors.primary} style={styles.message} />
        ) : (
          failed || <Text style={[styles.empty, { color: colors.textMuted }]}>No hay ventas por aprobar</Text>
        )
      }
    />
  );
}

function ToApproveRow({ sale }: { sale: PendingSale }) {
  const colors = useColors();
  const total = money.format(sale.total);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${sale.requestedBy.name}, ${total}`}
      onPress={() => router.push({ pathname: '/pending-sales/[id]', params: { id: sale.id } })}
      style={[styles.row, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.line}>
        <Text style={[styles.strong, { color: colors.text }]}>{sale.requestedBy.name}</Text>
        <Text style={[styles.strong, { color: colors.text }]}>{total}</Text>
      </View>
      <Text style={[styles.small, { color: colors.textMuted }]}>
        {sale.store.name} · {dateTime.format(new Date(sale.requestedAt))}
      </Text>
      <Text style={[styles.small, { color: colors.text }]}>
        {sale.items.map((item) => `${item.quantity} ${item.productName}`).join(', ')}
      </Text>
      {sale.shortages.map((shortage) => (
        <Text key={shortage.productId} style={[styles.small, { color: colors.destructive }]}>
          {shortage.productName}: {missingText(shortage.requested, shortage.available).toLowerCase()}
        </Text>
      ))}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  list: { padding: 16, gap: 8, flexGrow: 1, width: '100%', maxWidth: 432, alignSelf: 'center' },
  row: { borderWidth: 1, borderRadius: radius.card, padding: 12, gap: 4 },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  strong: { fontSize: 15, fontWeight: '600' },
  small: { fontSize: 13 },
  message: { padding: 16, gap: 12 },
  empty: { textAlign: 'center', padding: 24, fontSize: 14 },
});
