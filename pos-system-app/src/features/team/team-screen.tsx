import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { OwnerOnly } from '@/features/audit/owner-only';
import { radius, useColors } from '@/ui/theme';
import { SellersTab } from './sellers-tab';
import { UsersTab } from './users-tab';

const TABS = [
  { value: 'users', label: 'Usuarios', Content: UsersTab },
  { value: 'sellers', label: 'Vendedores', Content: SellersTab },
] as const;

export function TeamScreen() {
  return (
    <OwnerOnly>
      <Team />
    </OwnerOnly>
  );
}

function Team() {
  const colors = useColors();
  const [current, setCurrent] = useState<(typeof TABS)[number]['value']>('users');
  const { Content } = TABS.find((tab) => tab.value === current) ?? TABS[0];

  return (
    <View style={[styles.fill, { backgroundColor: colors.page }]}>
      <View
        accessibilityRole="tablist"
        accessibilityLabel="Equipo"
        style={[styles.track, { backgroundColor: colors.track }]}>
        {TABS.map(({ value, label }) => {
          const selected = value === current;
          return (
            <Pressable
              key={value}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              accessibilityLabel={label}
              onPress={() => setCurrent(value)}
              style={[styles.tab, selected && { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[styles.text, { color: selected ? colors.text : colors.textMuted }, selected && styles.selected]}>
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <Content />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  track: { flexDirection: 'row', borderRadius: radius.control, padding: 3, margin: 16, marginBottom: 0 },
  tab: {
    flex: 1,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.control - 2,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  text: { fontSize: 14 },
  selected: { fontWeight: '600' },
});
