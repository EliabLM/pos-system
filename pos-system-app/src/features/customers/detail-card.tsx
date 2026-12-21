import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { radius, useColors } from '@/ui/theme';

export function DetailCard({ children }: { children: ReactNode }) {
  const colors = useColors();
  return <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>{children}</View>;
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: radius.card, padding: 14, gap: 12 },
});
