import { StyleSheet, Text, View } from 'react-native';

import type { PurchaseTone } from '@/features/purchases/purchase-payments';
import { radius, useColors } from '@/ui/theme';

export function Pill({ label, tone }: { label: string; tone: PurchaseTone | 'plain' }) {
  const colors = useColors();
  const looks = {
    plain: { color: colors.text, backgroundColor: colors.track },
    neutral: { color: colors.text, backgroundColor: colors.track },
    warning: { color: colors.warningText, backgroundColor: colors.warning },
    danger: { color: colors.down, backgroundColor: colors.destructiveSoft },
    success: { color: colors.successText, backgroundColor: colors.success },
    muted: { color: colors.textMuted, backgroundColor: colors.track },
  } as const;
  return <Text style={[styles.pill, looks[tone]]}>{label}</Text>;
}

export function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const colors = useColors();
  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.textMuted }]}>
        {title}
      </Text>
      {children}
    </View>
  );
}

export function Rows({ children }: { children: React.ReactNode }) {
  const colors = useColors();
  return <View style={[styles.rows, { backgroundColor: colors.card, borderColor: colors.border }]}>{children}</View>;
}

const styles = StyleSheet.create({
  pill: { fontSize: 12, paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.control, overflow: 'hidden', alignSelf: 'flex-start', flexShrink: 0 },
  section: { gap: 8 },
  sectionTitle: { fontSize: 14, fontWeight: '600' },
  rows: { borderWidth: 1, borderRadius: radius.card, overflow: 'hidden' },
});
