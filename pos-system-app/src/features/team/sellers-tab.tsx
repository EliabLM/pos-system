import type { Seller } from '@pos/dto-types';
import { router, Stack } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { ReadFailure } from '@/features/customers/read-failure';
import { Notice } from '@/features/expenses/notice';
import { radius, useColors } from '@/ui/theme';
import { initialsOf } from './format';
import { useTeamSellers } from './use-sellers';

export function SellersTab() {
  const colors = useColors();
  const sellers = useTeamSellers();
  const items = sellers.data ?? [];

  return (
    <View style={[styles.fill, { backgroundColor: colors.page }]}>
      <Stack.Screen options={{ headerRight: () => <NewSellerLink /> }} />
      <FlatList
        accessibilityLabel="Lista de vendedores"
        data={items}
        keyExtractor={(item) => item.id}
        renderItem={({ item, index }) => (
          <SellerRow seller={item} first={index === 0} last={index === items.length - 1} />
        )}
        contentContainerStyle={styles.list}
        refreshing={sellers.isRefetching}
        onRefresh={() => void sellers.refetch()}
        ListHeaderComponent={
          <View style={styles.header}>
            <Text style={[styles.intro, { color: colors.textMuted }]}>
              Personas a las que se atribuyen las ventas. Cada propietario y administrador tiene su vendedor propio;
              aquí también se crean vendedores sin cuenta.
            </Text>
            {sellers.isError && <ReadFailure read={sellers} />}
          </View>
        }
        ListEmptyComponent={
          sellers.isPending ? (
            <ActivityIndicator color={colors.primary} style={styles.loading} />
          ) : sellers.data ? (
            <Text style={[styles.empty, { color: colors.textMuted, backgroundColor: colors.card, borderColor: colors.border }]}>
              Todavía no hay vendedores. Crea el primero para poder atribuir ventas.
            </Text>
          ) : undefined
        }
        ListFooterComponent={
          <View style={[styles.note, { borderColor: colors.border }]}>
            <SymbolView name={{ ios: 'info.circle', android: 'info', web: 'info' }} tintColor={colors.textMuted} size={16} />
            <Text style={[styles.noteText, { color: colors.textMuted }]}>
              Un vendedor inactivo o eliminado deja de aparecer al registrar ventas, pero sus ventas anteriores lo
              conservan. Los vendedores con cuenta se editan desde Usuarios.
            </Text>
          </View>
        }
      />
      <Notice />
    </View>
  );
}

function NewSellerLink() {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Nuevo vendedor"
      onPress={() => router.push('/team/sellers/new')}
      style={styles.link}>
      <SymbolView name={{ ios: 'plus', android: 'add', web: 'add' }} tintColor={colors.successText} size={18} />
      <Text style={[styles.linkText, { color: colors.successText }]}>Nuevo</Text>
    </Pressable>
  );
}

function SellerRow({ seller, first, last }: { seller: Seller; first: boolean; last: boolean }) {
  const colors = useColors();
  const name = { color: seller.isActive ? colors.text : colors.textMuted };
  const marks = [seller.hasAccount && 'Cuenta', !seller.isActive && 'Inactivo'].filter(Boolean);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[seller.name, ...marks].join(', ')}
      onPress={() => router.push({ pathname: '/team/sellers/[id]', params: { id: seller.id } })}
      style={[
        styles.row,
        { backgroundColor: colors.card, borderColor: colors.border },
        first && styles.firstRow,
        last && styles.lastRow,
      ]}>
      <View style={[styles.avatar, { backgroundColor: colors.page, borderColor: colors.border }]}>
        <Text style={[styles.initials, name]}>{initialsOf(seller.name)}</Text>
      </View>
      <View style={styles.details}>
        <Text style={[styles.name, name]}>{seller.name}</Text>
        {seller.hasAccount && (
          <Text style={[styles.badge, { color: colors.successText, backgroundColor: colors.success }]}>Cuenta</Text>
        )}
        {!seller.isActive && (
          <Text style={[styles.badge, { color: colors.text, backgroundColor: colors.page }]}>Inactivo</Text>
        )}
      </View>
      <Text style={[styles.chevron, { color: colors.textMuted }]}>›</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  list: { padding: 16, width: '100%', maxWidth: 480, alignSelf: 'center' },
  header: { gap: 12, paddingBottom: 12 },
  intro: { fontSize: 13 },
  link: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 4 },
  linkText: { fontSize: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderTopWidth: 0, padding: 12 },
  firstRow: { borderTopWidth: 1, borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card },
  lastRow: { borderBottomLeftRadius: radius.card, borderBottomRightRadius: radius.card },
  avatar: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  initials: { fontSize: 14, fontWeight: '600' },
  details: { flex: 1, minWidth: 0, gap: 4, alignItems: 'flex-start' },
  name: { fontSize: 15, fontWeight: '500' },
  badge: { fontSize: 12, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2, overflow: 'hidden' },
  chevron: { fontSize: 22 },
  loading: { padding: 24 },
  empty: { textAlign: 'center', fontSize: 14, padding: 24, borderWidth: 1, borderRadius: radius.card },
  note: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
    padding: 12,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: radius.card,
  },
  noteText: { flex: 1, fontSize: 13 },
});
