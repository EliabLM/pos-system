import { ApiClientError } from '@pos/api-client';
import type { ShiftHistoryItem } from '@pos/dto-types';
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useMe } from '@/features/session/app-session';
import { OFFLINE_MESSAGE } from '@/features/session/sign-in-error';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { dateTime } from './format';
import { HistoryFilters, NO_FILTERS } from './history-filters';
import { parseDay } from './parse-day';
import { HISTORY_PAGE_SIZE, useShiftHistory } from './use-shift-history';

interface ShiftHistoryProps {
  /** What goes above the historial: the current shift or the opening. */
  children: ReactNode;
  /** The historial waits until the current shift is known. */
  enabled: boolean;
  refreshing: boolean;
  onRefresh: () => void;
}

/** The Turno tab: the current shift and, below, the historial, loading more on scroll. */
export function ShiftHistory({ children, enabled, refreshing, onRefresh }: ShiftHistoryProps) {
  const colors = useColors();
  const { data: me } = useMe();
  const [filters, setFilters] = useState(NO_FILTERS);
  const date = parseDay(filters.day);
  const cashRegisterId = filters.register?.id ?? null;
  const history = useShiftHistory({ date, cashRegisterId }, enabled);
  const filtered = date !== null || cashRegisterId !== null;
  // An answer of the API says why; anything else is the connection.
  const failure = history.error instanceof ApiClientError ? history.error.message : OFFLINE_MESSAGE;
  // Its own button: the current shift above has its «Reintentar».
  const failed = history.isError && (
    <View style={styles.section}>
      <Text accessibilityRole="alert" style={[styles.error, { color: colors.destructive }]}>
        No se pudo cargar el historial. {failure}
      </Text>
      <Button
        title="Reintentar historial"
        variant="outline"
        loading={history.isFetching}
        onPress={() => void (history.isFetchNextPageError ? history.fetchNextPage() : history.refetch())}
      />
    </View>
  );
  const items = history.data?.pages.flatMap((page) => page.data) ?? [];

  const header = (
    <View style={styles.header}>
      {children}
      {enabled && (
        <View style={styles.section}>
          <View style={styles.heading}>
            <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
              Historial de turnos
            </Text>
            <Text style={{ color: colors.textMuted }}>
              {me?.role === 'ADMIN' ? 'Tus turnos' : 'Todos los turnos de la organización'}
            </Text>
          </View>
          <HistoryFilters value={filters} onChange={setFilters} />
          {/* With shifts on screen they stay, and the failure goes above them. */}
          {items.length > 0 && failed}
        </View>
      )}
    </View>
  );

  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: colors.page }]}>
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        <FlatList
          accessibilityLabel="Historial de turnos"
          data={enabled ? items : []}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => <ShiftRow shift={item} />}
          // An element, not a component: the fields of the current shift keep their focus.
          ListHeaderComponent={header}
          contentContainerStyle={styles.list}
          initialNumToRender={HISTORY_PAGE_SIZE}
          keyboardShouldPersistTaps="handled"
          onEndReachedThreshold={0.5}
          onEndReached={() => {
            if (history.hasNextPage && !history.isFetchingNextPage && !history.isError) void history.fetchNextPage();
          }}
          refreshing={refreshing || (history.isRefetching && !history.isFetchingNextPage)}
          onRefresh={() => {
            onRefresh();
            if (enabled) void history.refetch();
          }}
          ListEmptyComponent={
            !enabled ? undefined : history.isPending ? (
              <ActivityIndicator color={colors.primary} style={styles.loading} />
            ) : failed ? (
              failed
            ) : (
              <Text style={[styles.empty, { color: colors.textMuted }]}>
                {filtered ? 'No hay turnos con ese filtro' : 'Todavía no hay turnos'}
              </Text>
            )
          }
          ListFooterComponent={
            history.isFetchingNextPage ? <ActivityIndicator color={colors.primary} style={styles.loading} /> : undefined
          }
        />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const STATUS_LABEL: Record<ShiftHistoryItem['status'], string> = {
  OPEN: 'Abierto',
  CLOSING: 'En cierre',
  CLOSED: 'Cerrado',
};

function ShiftRow({ shift }: { shift: ShiftHistoryItem }) {
  const colors = useColors();
  const closed = shift.status === 'CLOSED';
  const opened = dateTime.format(new Date(shift.openedAt));
  const period = shift.closedAt ? `${opened} → ${dateTime.format(new Date(shift.closedAt))}` : opened;

  return (
    <Pressable
      accessibilityRole={closed ? 'button' : undefined}
      accessibilityLabel={closed ? `Ver reporte, ${shift.cashRegister.name}, ${opened}` : undefined}
      disabled={!closed}
      onPress={() => router.push({ pathname: '/shifts/[id]', params: { id: shift.id } })}
      style={[styles.row, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <Text style={[styles.name, { color: colors.text }]}>
        {shift.cashRegister.name} · {shift.store.name}
      </Text>
      <Text style={[styles.line, { color: colors.textMuted }]}>
        {shift.openedBy.name} · {period}
      </Text>
      <View style={styles.badges}>
        <Text style={[styles.badge, { color: closed ? colors.textMuted : colors.primary }]}>
          {STATUS_LABEL[shift.status]}
        </Text>
        {shift.forced && <Text style={[styles.badge, { color: colors.destructive }]}>Cierre forzado</Text>}
        {closed && <Text style={[styles.badge, styles.action, { color: colors.primary }]}>Ver reporte ›</Text>}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  list: { padding: 24, gap: 8, flexGrow: 1, width: '100%', maxWidth: 432, alignSelf: 'center' },
  header: { gap: 24, marginBottom: 8 },
  section: { gap: 12 },
  heading: { gap: 4 },
  title: { fontSize: 18, fontWeight: '600' },
  row: { borderWidth: 1, borderRadius: radius.card, padding: 12, gap: 4 },
  name: { fontSize: 15, fontWeight: '500' },
  line: { fontSize: 13 },
  badges: { flexDirection: 'row', gap: 12 },
  badge: { fontSize: 13, fontWeight: '500' },
  action: { marginLeft: 'auto' },
  loading: { padding: 24 },
  error: { fontSize: 14 },
  empty: { textAlign: 'center', padding: 24, fontSize: 14 },
});
