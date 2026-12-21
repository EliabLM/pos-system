import { StyleSheet, Text, View } from 'react-native';

import { useColors } from '@/ui/theme';

export function Row({ label, value, strong, color }: { label: string; value: string; strong?: boolean; color?: string }) {
  const colors = useColors();
  return (
    <View accessible accessibilityLabel={`${label}: ${value}`} style={styles.row}>
      <Text style={[{ color: colors.textMuted }, strong && [styles.strong, { color: color ?? colors.text }]]}>{label}</Text>
      <Text style={[styles.value, { color: color ?? colors.text }, strong && styles.strong]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  value: { fontSize: 15, fontWeight: '500' },
  strong: { fontSize: 15, fontWeight: '700' },
});
