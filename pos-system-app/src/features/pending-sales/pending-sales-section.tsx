import type { PendingSale } from '@pos/dto-types';
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useMe } from '@/features/session/app-session';
import { failureOf } from '@/features/shift/failure';
import { dateTime, money } from '@/features/shift/format';
import { radius, useColors } from '@/ui/theme';
import { pendingStatusLabel } from './format';
import { usePendingSales } from './use-pending-sales';

/**
 * Above the list of sales, the administrator's ventas pendientes de aprobación
 * with their status. The owner's are in its own inbox; with none, nothing shows.
 */
export function PendingSalesSection() {
  const colors = useColors();
  const { data: me } = useMe();
  const pending = usePendingSales(me?.role === 'ADMIN');

  if (me?.role !== 'ADMIN') return null;
  if (pending.isError && !pending.data) {
    return <Text style={{ color: colors.destructive }}>{failureOf(pending.error)}</Text>;
  }
  if (!pending.data || pending.data.length === 0) return null;

  return (
    <View accessibilityLabel="Ventas pendientes de aprobación" style={styles.section}>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
        Pendientes de aprobación
      </Text>
      {pending.data.map((item) => (
        <PendingRow key={item.id} pending={item} />
      ))}
    </View>
  );
}

function PendingRow({ pending }: { pending: PendingSale }) {
  const colors = useColors();
  const status = pendingStatusLabel(pending.status);
  const total = money.format(pending.total);
  const statusColor =
    pending.status === 'PENDING'
      ? colors.primary
      : pending.status === 'REJECTED'
        ? colors.destructive
        : colors.textMuted;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${status}, ${total}`}
      onPress={() => router.push({ pathname: '/pending-sales/[id]', params: { id: pending.id } })}
      style={[styles.row, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.line}>
        <Text style={[styles.badge, { color: statusColor }]}>{status}</Text>
        <Text style={[styles.total, { color: colors.text }]}>{total}</Text>
      </View>
      <Text style={[styles.small, { color: colors.textMuted }]}>
        {dateTime.format(new Date(pending.requestedAt))} ·{' '}
        {pending.items.map((item) => `${item.quantity} ${item.productName}`).join(', ')}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  section: { gap: 8, paddingBottom: 8 },
  title: { fontSize: 16, fontWeight: '600' },
  row: { borderWidth: 1, borderRadius: radius.card, padding: 12, gap: 4 },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  total: { fontSize: 15, fontWeight: '600' },
  badge: { fontSize: 13, fontWeight: '600' },
  small: { fontSize: 13 },
});
