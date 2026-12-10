import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native';

import { radius, useColors } from './theme';

interface ButtonProps {
  title: string;
  onPress: () => void;
  loading?: boolean;
  variant?: 'primary' | 'outline';
  /** When the title alone does not say which one it is. */
  accessibilityLabel?: string;
}

export function Button({ title, onPress, loading = false, variant = 'primary', accessibilityLabel }: ButtonProps) {
  const colors = useColors();
  const outline = variant === 'outline';
  const color = outline ? colors.text : colors.primaryText;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: loading, busy: loading }}
      disabled={loading}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        outline ? { borderWidth: 1, borderColor: colors.border } : { backgroundColor: colors.primary },
        (pressed || loading) && styles.dimmed,
      ]}>
      {loading && <ActivityIndicator color={color} />}
      <Text style={[styles.title, { color }]}>{title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: radius.control,
    paddingHorizontal: 16,
  },
  dimmed: { opacity: 0.7 },
  title: { fontSize: 15, fontWeight: '500' },
});
