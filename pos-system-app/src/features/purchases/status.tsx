import { StyleSheet, Text } from 'react-native';

import { dayKey } from '@/features/audit/format';
import { shortDay } from '@/features/expenses/format';
import { radius, useColors } from '@/ui/theme';
import { purchaseStateOf, type PurchaseTone } from './purchase-payments';

export const purchaseDay = (iso: string) => shortDay(dayKey(new Date(iso)));

export const purchaseDayOf = shortDay;

export function StatusBadge({ purchase }: { purchase: Parameters<typeof purchaseStateOf>[0] }) {
  const colors = useColors();
  const { label, tone } = purchaseStateOf(purchase);
  const looks: Record<PurchaseTone, { color: string; backgroundColor: string }> = {
    neutral: { color: colors.text, backgroundColor: colors.track },
    warning: { color: colors.warningText, backgroundColor: colors.warning },
    danger: { color: colors.down, backgroundColor: colors.destructiveSoft },
    success: { color: colors.successText, backgroundColor: colors.success },
    muted: { color: colors.textMuted, backgroundColor: colors.track },
  };

  return <Text style={[styles.badge, looks[tone]]}>{label}</Text>;
}

const styles = StyleSheet.create({
  badge: { fontSize: 12, paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.control, overflow: 'hidden', flexShrink: 0 },
});
