import type { Purchase } from '@pos/dto-types';
import { StyleSheet, Text } from 'react-native';

import { dayKey } from '@/features/audit/format';
import { shortDay } from '@/features/expenses/format';
import { radius, useColors } from '@/ui/theme';

export const STATUS_LABELS: Record<Purchase['status'], string> = {
  PENDING: 'Pendiente',
  RECEIVED: 'Recibida',
  CANCELLED: 'Cancelada',
};

export const purchaseDay = (iso: string) => shortDay(dayKey(new Date(iso)));

export function StatusBadge({ status }: { status: Purchase['status'] }) {
  const colors = useColors();
  const look = {
    PENDING: { color: colors.warningText, backgroundColor: colors.warning },
    RECEIVED: { color: colors.successText, backgroundColor: colors.success },
    CANCELLED: { color: colors.text, backgroundColor: colors.track },
  }[status];

  return <Text style={[styles.badge, look]}>{STATUS_LABELS[status]}</Text>;
}

const styles = StyleSheet.create({
  badge: { fontSize: 12, paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.control, overflow: 'hidden', flexShrink: 0 },
});
