import type { StockMovement } from '@pos/dto-types';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, SectionList, StyleSheet, Text, View } from 'react-native';

import { dayKey } from '@/features/audit/format';
import { OwnerOnly } from '@/features/audit/owner-only';
import { PERIODS, rangeText } from '@/features/expenses/format';
import { Notice } from '@/features/expenses/notice';
import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { byDay, changeOf, signed, timeOf, typeLabel, units } from './format';
import { RegisterShortcuts } from './register-shortcuts';
import { MovementFiltersSheet, NO_FILTERS, queryOf, type MovementFilters } from './movement-filters';
import { TypeBadge, useChangeColor } from './type-badge';
import { useMovements } from './use-movements';

export function InventoryScreen() {
  return (
    <OwnerOnly>
      <MovementList />
    </OwnerOnly>
  );
}

function MovementList() {
  const colors = useColors();
  const [filters, setFilters] = useState<MovementFilters>(NO_FILTERS);
  const [editing, setEditing] = useState(false);
  const today = dayKey(new Date());
  const query = queryOf(filters, today);
  const list = useMovements(query);
  const movements = list.data?.pages.flatMap((page) => page.data) ?? [];

  const chips: { label: string; clear: Partial<MovementFilters> }[] = [];
  if (filters.period !== NO_FILTERS.period) {
    chips.push({
      label: PERIODS.find((period) => period.value === filters.period)?.label ?? 'Rango',
      clear: { period: NO_FILTERS.period, from: '', to: '' },
    });
  }
  if (filters.type) chips.push({ label: typeLabel(filters.type), clear: { type: null } });
  if (filters.product) chips.push({ label: filters.product.name, clear: { product: null } });
  if (filters.user) chips.push({ label: filters.user.name, clear: { user: null } });
  if (filters.search) chips.push({ label: `“${filters.search}”`, clear: { search: '' } });
  const filtered = chips.length > 0;

  const failed = list.error && (
    <View style={styles.message}>
      <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
        No se pudieron cargar los movimientos. {failureOf(list.error)}
      </Text>
      <Button
        title="Reintentar"
        loading={list.isFetching}
        onPress={() => void (list.isFetchNextPageError ? list.fetchNextPage() : list.refetch())}
      />
    </View>
  );

  return (
    <View style={[styles.fill, { backgroundColor: colors.page }]}>
      <SectionList
        accessibilityLabel="Movimientos de inventario"
        sections={byDay(movements, today)}
        keyExtractor={(item) => item.id}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={styles.list}
        renderSectionHeader={({ section }) => (
          <Text accessibilityRole="header" style={[styles.day, { color: colors.textMuted }]}>
            {section.title}
          </Text>
        )}
        renderItem={({ item, index, section }) => (
          <MovementRow movement={item} first={index === 0} last={index === section.data.length - 1} />
        )}
        ListHeaderComponent={
          <View style={styles.header}>
            <Text style={{ color: colors.textMuted }}>
              Movimientos de stock: lo que entra, sale o se ajusta. El stock es de todo el negocio.
            </Text>
            <RegisterShortcuts captions />
            <View style={styles.line}>
              <Button
                title={filtered ? `Filtrar (${chips.length})` : 'Filtrar'}
                variant="outline"
                onPress={() => setEditing(true)}
              />
              <Text style={[styles.small, { color: colors.textMuted }]}>{rangeText(query, today)}</Text>
            </View>
            {filtered && (
              <View style={styles.chips}>
                {chips.map((chip) => (
                  <Pressable
                    key={chip.label}
                    accessibilityRole="button"
                    accessibilityLabel={`Quitar filtro ${chip.label}`}
                    onPress={() => setFilters({ ...filters, ...chip.clear })}
                    style={[styles.chip, { borderColor: colors.primary }]}>
                    <Text style={{ color: colors.text }}>{chip.label} ×</Text>
                  </Pressable>
                ))}
              </View>
            )}
            {movements.length > 0 && failed}
          </View>
        }
        refreshing={list.isRefetching && !list.isFetchingNextPage}
        onRefresh={() => void list.refetch()}
        ListEmptyComponent={
          list.isPending ? (
            <ActivityIndicator color={colors.primary} style={styles.loading} />
          ) : (
            failed || (
              <View style={[styles.empty, { borderColor: colors.border, backgroundColor: colors.card }]}>
                <Text style={[styles.centered, { color: colors.textMuted }]}>
                  {filtered ? 'No hay movimientos con estos filtros.' : 'No hay movimientos en los últimos 7 días.'}
                </Text>
                {filtered && <Button title="Quitar filtros" variant="outline" onPress={() => setFilters(NO_FILTERS)} />}
              </View>
            )
          )
        }
        ListFooterComponent={
          list.isFetchingNextPage ? (
            <ActivityIndicator color={colors.primary} style={styles.loading} />
          ) : list.hasNextPage && !list.isFetchNextPageError ? (
            <View style={styles.more}>
              <Button title="Cargar más" variant="outline" onPress={() => void list.fetchNextPage()} />
            </View>
          ) : undefined
        }
      />
      <Notice />
      {editing && (
        <MovementFiltersSheet
          value={filters}
          today={today}
          onClose={() => setEditing(false)}
          onApply={(next) => {
            setFilters(next);
            setEditing(false);
          }}
        />
      )}
    </View>
  );
}

function MovementRow({ movement, first, last }: { movement: StockMovement; first: boolean; last: boolean }) {
  const colors = useColors();
  const colorOf = useChangeColor();
  const change = changeOf(movement);
  const quantity = `${signed(change)} ${units(change)}`;
  const when = [timeOf(movement), movement.user?.name ?? 'Sistema'].join(' · ');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[typeLabel(movement.type), movement.product.name, quantity, when, movement.reason]
        .filter(Boolean)
        .join(', ')}
      onPress={() => router.push({ pathname: '/inventory/[id]', params: { id: movement.id } })}
      style={[
        styles.row,
        { backgroundColor: colors.card, borderColor: colors.border },
        first && styles.firstRow,
        last && styles.lastRow,
      ]}>
      <View style={styles.pair}>
        <Text style={[styles.name, { color: colors.text }]}>{movement.product.name}</Text>
        <Text style={[styles.quantity, { color: colorOf(movement) }]}>{quantity}</Text>
      </View>
      <View style={styles.pair}>
        <View style={styles.meta}>
          <TypeBadge type={movement.type} />
          <Text style={[styles.small, styles.shrink, { color: colors.textMuted }]}>{when}</Text>
        </View>
        <Text style={[styles.small, { color: colors.textMuted }]}>
          {movement.previousStock} → {movement.newStock}
        </Text>
      </View>
      {movement.reason && <Text style={[styles.small, { color: colors.text }]}>{movement.reason}</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  list: { padding: 16, paddingBottom: 80, width: '100%', maxWidth: 480, alignSelf: 'center' },
  header: { gap: 12 },
  line: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  pair: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 36, justifyContent: 'center', borderWidth: 1, borderRadius: 18, paddingHorizontal: 12 },
  day: { fontSize: 13, fontWeight: '600', paddingTop: 16, paddingBottom: 8 },
  row: { borderWidth: 1, borderTopWidth: 0, padding: 14, gap: 4 },
  firstRow: { borderTopWidth: 1, borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card },
  lastRow: { borderBottomLeftRadius: radius.card, borderBottomRightRadius: radius.card },
  name: { fontSize: 15, fontWeight: '600', flex: 1 },
  quantity: { fontSize: 15, fontWeight: '600' },
  meta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, flex: 1 },
  shrink: { flexShrink: 1 },
  small: { fontSize: 13 },
  loading: { padding: 24 },
  empty: { borderWidth: 1, borderRadius: radius.card, padding: 24, gap: 12, marginTop: 12 },
  centered: { textAlign: 'center' },
  message: { paddingVertical: 8, gap: 12 },
  more: { paddingVertical: 8 },
});
