import type { Me } from '@pos/dto-types';
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useKnownRole } from '@/features/session/app-session';
import { Card, Screen } from '@/ui/screen';
import { useColors } from '@/ui/theme';
import { SECTIONS, sectionsFor, type MoreSection } from './sections';

export function MoreScreen() {
  return (
    <Screen>
      <MoreList sections={SECTIONS} role={useKnownRole()} />
    </Screen>
  );
}

export function MoreList({ sections, role }: { sections: readonly MoreSection[]; role: Me['role'] | undefined }) {
  const colors = useColors();
  const visible = sectionsFor(sections, role);
  return (
    <Card>
      {visible.map((section, index) => (
        <Pressable
          key={section.key}
          accessibilityRole="button"
          accessibilityLabel={section.description ? `${section.title}, ${section.description}` : section.title}
          onPress={() => router.push(section.href)}
          style={[styles.row, index > 0 && { borderTopWidth: 1, borderTopColor: colors.border }]}>
          <View style={styles.text}>
            <Text style={[styles.title, { color: colors.text }]}>{section.title}</Text>
            {section.description && <Text style={{ color: colors.textMuted }}>{section.description}</Text>}
          </View>
          <Text style={[styles.chevron, { color: colors.textMuted }]}>›</Text>
        </Pressable>
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  text: { flex: 1, gap: 2 },
  title: { fontSize: 16, fontWeight: '500' },
  chevron: { fontSize: 24 },
});
