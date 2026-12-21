import { router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { OwnerOnly } from '@/features/audit/owner-only';
import { IconTile } from '@/ui/icon-tile';
import { radius, useColors } from '@/ui/theme';
import type { Catalog } from './catalog';
import { CATALOGS } from './catalogs';
import { useCatalogItems } from './use-catalog';

export function SettingsScreen() {
  const colors = useColors();
  return (
    <OwnerOnly>
      <ScrollView style={{ backgroundColor: colors.page }} contentContainerStyle={styles.content}>
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          {CATALOGS.map((catalog, index) => (
            <CatalogRow key={catalog.slug} catalog={catalog} first={index === 0} />
          ))}
        </View>
      </ScrollView>
    </OwnerOnly>
  );
}

function CatalogRow({ catalog, first }: { catalog: Catalog; first: boolean }) {
  const colors = useColors();
  const items = useCatalogItems(catalog);
  const count = items.data?.length;
  const { description, icon, tone } = catalog.menu;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[catalog.title, description, count].filter((part) => part !== undefined).join(', ')}
      onPress={() => router.push({ pathname: '/settings/[section]', params: { section: catalog.slug } })}
      style={[styles.row, !first && { borderTopWidth: 1, borderTopColor: colors.border }]}>
      <IconTile
        name={icon}
        color={tone === 'accent' ? colors.successText : tone === 'destructive' ? colors.destructive : colors.text}
        background={tone === 'accent' ? colors.accentSoft : colors.page}
      />
      <View style={styles.text}>
        <Text style={[styles.title, { color: colors.text }]}>{catalog.title}</Text>
        <Text style={{ color: colors.textMuted }}>{description}</Text>
      </View>
      {count !== undefined && <Text style={{ color: colors.textMuted }}>{count}</Text>}
      <Text style={[styles.chevron, { color: colors.textMuted }]}>›</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, width: '100%', maxWidth: 480, alignSelf: 'center' },
  card: { borderWidth: 1, borderRadius: radius.card, paddingHorizontal: 14 },
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  text: { flex: 1, gap: 2 },
  title: { fontSize: 16, fontWeight: '500' },
  chevron: { fontSize: 24 },
});
