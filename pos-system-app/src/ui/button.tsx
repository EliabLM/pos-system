import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native';

import { radius, useColors } from './theme';

interface ButtonProps {
  title: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  variant?: 'primary' | 'outline' | 'destructive' | 'danger';
  accessibilityLabel?: string;
}

export function Button({ title, onPress, loading = false, disabled = false, variant = 'primary', accessibilityLabel }: ButtonProps) {
  const colors = useColors();
  const looks = {
    primary: { color: colors.primaryText, box: { backgroundColor: colors.primary } },
    outline: { color: colors.text, box: { borderWidth: 1, borderColor: colors.border } },
    destructive: { color: colors.destructiveText, box: { backgroundColor: colors.destructive } },
    danger: { color: colors.destructive, box: { borderWidth: 1, borderColor: colors.destructive } },
  };
  const { color, box } = looks[variant];
  const blocked = loading || disabled;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: blocked, busy: loading }}
      disabled={blocked}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        box,
        (pressed || blocked) && styles.dimmed,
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
