import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { radius, useColors } from '@/ui/theme';
import { KINDS } from './format';

export function RegisterShortcuts({ productId, captions = false }: { productId?: string; captions?: boolean }) {
  const colors = useColors();
  return (
    <View style={styles.row}>
      {KINDS.map(({ type, label, caption }) => (
        <Pressable
          key={type}
          accessibilityRole="button"
          accessibilityLabel={label}
          onPress={() => router.push({ pathname: '/inventory/new', params: { type, ...(productId ? { productId } : {}) } })}
          style={({ pressed }) => [
            styles.button,
            { borderColor: colors.border, backgroundColor: colors.card },
            pressed && styles.pressed,
          ]}>
          <Text style={[styles.label, { color: colors.text }]}>{label}</Text>
          {captions && <Text style={[styles.caption, { color: colors.textMuted }]}>{caption}</Text>}
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8 },
  button: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderRadius: radius.control, padding: 6 },
  pressed: { opacity: 0.7 },
  label: { fontSize: 15, fontWeight: '500' },
  caption: { fontSize: 12 },
});
