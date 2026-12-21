import { Stack } from 'expo-router';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { failureOf } from '@/features/shift/failure';
import { radius, useColors } from '@/ui/theme';

interface ActiveSwitchProps {
  hint: string;
  value: boolean;
  disabled: boolean;
  onChange: (value: boolean) => void;
}

export function ActiveSwitch({ hint, value, disabled, onChange }: ActiveSwitchProps) {
  const colors = useColors();
  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.grow}>
        <Text style={[styles.strong, { color: colors.text }]}>Activo</Text>
        <Text style={[styles.small, { color: colors.textMuted }]}>{hint}</Text>
      </View>
      <Switch
        accessibilityRole="switch"
        accessibilityLabel="Activo"
        value={value}
        disabled={disabled}
        onValueChange={onChange}
        trackColor={{ true: colors.primary, false: colors.border }}
        thumbColor="#ffffff"
      />
    </View>
  );
}

interface ActionButtonProps {
  title: string;
  icon: SymbolViewProps['name'];
  danger?: boolean;
  disabled?: boolean;
  onPress: () => void;
}

export function ActionButton({ title, icon, danger, disabled, onPress }: ActionButtonProps) {
  const colors = useColors();
  const color = danger ? colors.destructive : colors.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.action,
        { borderColor: danger ? colors.destructive : colors.border, backgroundColor: danger ? undefined : colors.card },
      ]}>
      <SymbolView name={icon} tintColor={color} size={18} />
      <Text style={[styles.strong, { color }]}>{title}</Text>
    </Pressable>
  );
}

export function Failure({ error }: { error: Error }) {
  const colors = useColors();
  return (
    <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
      {failureOf(error)}
    </Text>
  );
}

export function Form({ title, footer, children }: { title: string; footer: ReactNode; children: ReactNode }) {
  const colors = useColors();
  return (
    <SafeAreaView edges={['bottom']} style={[styles.fill, { backgroundColor: colors.page }]}>
      <Stack.Screen options={{ title }} />
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
        <View style={[styles.footer, { borderTopColor: colors.border, backgroundColor: colors.card }]}>
          <View style={styles.column}>{footer}</View>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, gap: 14, width: '100%', maxWidth: 480, alignSelf: 'center' },
  grow: { flex: 1 },
  small: { fontSize: 13 },
  strong: { fontSize: 15, fontWeight: '500' },
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: radius.card, padding: 14 },
  action: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: radius.control,
  },
  footer: { borderTopWidth: 1, padding: 16 },
  column: { width: '100%', maxWidth: 448, alignSelf: 'center' },
});
