import type { CustomerPurchase } from '@pos/dto-types';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { money } from '@/features/shift/format';
import { type Colors, useColors } from '@/ui/theme';
import { since } from './customer-statistics';
import { DetailCard } from './detail-card';
import { ReadFailure } from './read-failure';
import { useRecentPurchases } from './use-customer';

export function RecentPurchasesSection({ customerId }: { customerId: string }) {
  const colors = useColors();
  const purchases = useRecentPurchases(customerId);

  return (
    <DetailCard>
      <Text accessibilityRole="header" style={[styles.heading, { color: colors.text }]}>
        Compras recientes
      </Text>
      {purchases.isPending && <ActivityIndicator color={colors.primary} />}
      {purchases.isError && <ReadFailure read={purchases} />}
      {purchases.data?.data.length === 0 && (
        <Text style={{ color: colors.textMuted }}>No hay compras registradas</Text>
      )}
      {purchases.data?.data.map((purchase) => (
        <Purchase key={purchase.id} purchase={purchase} />
      ))}
    </DetailCard>
  );
}

function badgeOf({ status, overdue }: CustomerPurchase, colors: Colors) {
  if (overdue) return { label: 'Vencido', background: colors.destructive, color: colors.destructiveText };
  if (status === 'PAID') return { label: 'Pagado', background: colors.success, color: colors.successText };
  if (status === 'CREDIT') return { label: 'Pendiente', background: colors.warning, color: colors.warningText };
  return { label: 'Cancelado', background: colors.track, color: colors.text };
}

function Purchase({ purchase }: { purchase: CustomerPurchase }) {
  const colors = useColors();
  const badge = badgeOf(purchase, colors);
  const total = money.format(purchase.total);
  const when = since(purchase.saleDate);

  return (
    <View
      accessible
      accessibilityLabel={`Venta ${purchase.saleNumber}, ${badge.label}, ${total}, ${when}`}
      style={[styles.row, { borderColor: colors.border }]}>
      <View style={styles.text}>
        <Text style={[styles.number, { color: colors.text }]}>Venta {purchase.saleNumber}</Text>
        <Text style={[styles.small, { color: colors.textMuted }]}>{when}</Text>
      </View>
      <View style={styles.amount}>
        <Text style={[styles.total, { color: colors.text }]}>{total}</Text>
        <Text style={[styles.badge, { backgroundColor: badge.background, color: badge.color }]}>{badge.label}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  heading: { fontSize: 16, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, borderTopWidth: 1, paddingTop: 12 },
  text: { flex: 1, gap: 2 },
  number: { fontSize: 15 },
  small: { fontSize: 13 },
  amount: { alignItems: 'flex-end', gap: 4 },
  total: { fontSize: 15, fontWeight: '700' },
  badge: { fontSize: 12, borderRadius: 6, overflow: 'hidden', paddingHorizontal: 8, paddingVertical: 1 },
});
