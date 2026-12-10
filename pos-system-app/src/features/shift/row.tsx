import { StyleSheet, Text, View } from 'react-native';

import { useColors } from '@/ui/theme';

/** A figure of the shift, read as one by screen readers. */
export function Row({ label, value }: { label: string; value: string }) {
  const colors = useColors();
  return (
    <View accessible accessibilityLabel={`${label}: ${value}`} style={styles.row}>
      <Text style={{ color: colors.textMuted }}>{label}</Text>
      <Text style={[styles.value, { color: colors.text }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  value: { fontSize: 15, fontWeight: '500' },
});
