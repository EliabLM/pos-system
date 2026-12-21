import { router } from 'expo-router';
import type { SymbolViewProps } from 'expo-symbols';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useKnownRole } from '@/features/session/app-session';
import { useSuppliers } from '@/features/suppliers/use-suppliers';
import { IconTile } from '@/ui/icon-tile';
import { radius, useColors } from '@/ui/theme';
import type { Catalog } from './catalog';
import { CATALOGS } from './catalogs';
import { useCashRegisters } from './use-cash-registers';
import { useCatalogItems } from './use-catalog';

export function SettingsScreen() {
  const colors = useColors();
  const role = useKnownRole();
  const owner = role === 'OWNER';
  const [stores, ...others] = owner ? CATALOGS : [];

  return (
    <ScrollView style={{ backgroundColor: colors.page }} contentContainerStyle={styles.content}>
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        {stores && <CatalogRow catalog={stores} first />}
        <CashRegistersRow first={!owner} owner={owner} />
        {owner && <SuppliersRow />}
        {others.map((catalog) => (
          <CatalogRow key={catalog.slug} catalog={catalog} first={false} />
        ))}
      </View>
    </ScrollView>
  );
}

function CatalogRow({ catalog, first }: { catalog: Catalog; first: boolean }) {
  const colors = useColors();
  const items = useCatalogItems(catalog);
  const { description, icon, tone } = catalog.menu;

  return (
    <SectionRow
      title={catalog.title}
      description={description}
      count={items.data?.length}
      icon={icon}
      color={tone === 'accent' ? colors.successText : tone === 'destructive' ? colors.destructive : colors.text}
      background={tone === 'accent' ? colors.accentSoft : colors.page}
      first={first}
      onPress={() => router.push({ pathname: '/settings/[section]', params: { section: catalog.slug } })}
    />
  );
}

function CashRegistersRow({ first, owner }: { first: boolean; owner: boolean }) {
  const colors = useColors();
  const registers = useCashRegisters();

  return (
    <SectionRow
      title="Cajas"
      description={owner ? 'Puntos de cobro de cada tienda' : 'Puntos de cobro de tu tienda'}
      count={registers.data?.length}
      icon={{ ios: 'banknote', android: 'payments', web: 'payments' }}
      color={colors.successText}
      background={colors.page}
      first={first}
      onPress={() => router.push('/settings/cash-registers')}
    />
  );
}

function SuppliersRow() {
  const colors = useColors();
  const suppliers = useSuppliers();

  return (
    <SectionRow
      title="Proveedores"
      description="A quién le compras"
      count={suppliers.data?.length}
      icon={{ ios: 'truck.box', android: 'local_shipping', web: 'local_shipping' }}
      color={colors.text}
      background={colors.page}
      first={false}
      onPress={() => router.push('/settings/suppliers')}
    />
  );
}

interface SectionRowProps {
  title: string;
  description: string;
  count: number | undefined;
  icon: SymbolViewProps['name'];
  color: string;
  background: string;
  first: boolean;
  onPress: () => void;
}

function SectionRow({ title, description, count, icon, color, background, first, onPress }: SectionRowProps) {
  const colors = useColors();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[title, description, count].filter((part) => part !== undefined).join(', ')}
      onPress={onPress}
      style={[styles.row, !first && { borderTopWidth: 1, borderTopColor: colors.border }]}>
      <IconTile name={icon} color={color} background={background} />
      <View style={styles.text}>
        <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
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
