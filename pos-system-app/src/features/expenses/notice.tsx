import { useSyncExternalStore } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { radius, useColors } from '@/ui/theme';

const VISIBLE_MS = 4000;

let message: string | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

function show(next: string | null) {
  message = next;
  listeners.forEach((listener) => listener());
}

export function announce(next: string) {
  clearTimeout(timer);
  show(next);
  timer = setTimeout(() => show(null), VISIBLE_MS);
}

export function clearNotice() {
  clearTimeout(timer);
  show(null);
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export function Notice() {
  const colors = useColors();
  const current = useSyncExternalStore(subscribe, () => message);
  if (!current) return null;
  return (
    <View pointerEvents="none" style={styles.wrap}>
      <Text accessibilityRole="alert" style={[styles.text, { backgroundColor: colors.text, color: colors.card }]}>
        {current}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 12, right: 12, bottom: 24, alignItems: 'center' },
  text: { width: '100%', maxWidth: 432, padding: 14, borderRadius: radius.card, overflow: 'hidden', fontSize: 14 },
});
