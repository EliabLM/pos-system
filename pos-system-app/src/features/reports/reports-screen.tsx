import { router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { OwnerOnly } from '@/features/audit/owner-only';
import { IconTile } from '@/ui/icon-tile';
import { radius, useColors } from '@/ui/theme';
import { REPORT_GROUPS, type ReportGroup } from './catalog';

export function ReportsScreen() {
  const colors = useColors();
  return (
    <OwnerOnly>
      <ScrollView style={{ backgroundColor: colors.page }} contentContainerStyle={styles.content}>
        {REPORT_GROUPS.map((group) => (
          <Group key={group.title} group={group} />
        ))}
      </ScrollView>
    </OwnerOnly>
  );
}

function Group({ group }: { group: ReportGroup }) {
  const colors = useColors();
  return (
    <View style={styles.group}>
      <Text accessibilityRole="header" style={[styles.heading, { color: colors.textMuted }]}>
        {group.title}
      </Text>
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        {group.reports.map(({ slug, title, description }, index) => (
          <Pressable
            key={slug}
            accessibilityRole="button"
            accessibilityLabel={`${title}, ${description}`}
            onPress={() => router.push({ pathname: '/reports/[report]', params: { report: slug } })}
            style={[styles.row, index > 0 && { borderTopWidth: 1, borderTopColor: colors.border }]}>
            <IconTile
              name={{ ios: 'chart.bar', android: 'bar_chart' }}
              color={colors.series[group.color]}
              background={colors.page}
            />
            <View style={styles.text}>
              <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
              <Text style={[styles.description, { color: colors.textMuted }]}>{description}</Text>
            </View>
            <Text style={[styles.chevron, { color: colors.textMuted }]}>›</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 24 },
  group: { gap: 12 },
  heading: { fontSize: 13, fontWeight: '600' },
  card: { borderWidth: 1, borderRadius: radius.card },
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 10 },
  text: { flex: 1, gap: 2 },
  title: { fontSize: 15 },
  description: { fontSize: 13, lineHeight: 18 },
  chevron: { fontSize: 24 },
});
