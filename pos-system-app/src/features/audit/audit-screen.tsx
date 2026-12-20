import type { AuditLogEntry } from '@pos/dto-types';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, SectionList, StyleSheet, Text, View } from 'react-native';

import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { AuditFiltersSheet } from './audit-filters';
import { dayHeading, dayKey, eventLabelOf, groupByDay, time, whoOf } from './format';
import { OwnerOnly } from './owner-only';
import { countFilters, NO_FILTERS, useAuditLogs, type AuditFilters } from './use-audit';

export function AuditScreen() {
  return (
    <OwnerOnly>
      <AuditList />
    </OwnerOnly>
  );
}

function AuditList() {
  const colors = useColors();
  const [filters, setFilters] = useState<AuditFilters>(NO_FILTERS);
  const [editing, setEditing] = useState(false);
  const logs = useAuditLogs(filters);
  const entries = logs.data?.pages.flatMap((page) => page.data) ?? [];
  const today = dayKey(new Date());
  const sections = groupByDay(entries).map((group) => ({
    day: group.day,
    title: dayHeading(group.day, today),
    data: group.entries,
  }));
  const active = countFilters(filters);

  const failed = logs.error && (
    <View style={styles.message}>
      <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
        {failureOf(logs.error)}
      </Text>
      <Button
        title="Reintentar"
        loading={logs.isFetching}
        onPress={() => void (logs.isFetchNextPageError ? logs.fetchNextPage() : logs.refetch())}
      />
    </View>
  );

  return (
    <>
      <SectionList
        accessibilityLabel="Bitácora del negocio"
        style={{ backgroundColor: colors.page }}
        sections={sections}
        keyExtractor={(item) => item.id}
        stickySectionHeadersEnabled={false}
        renderSectionHeader={({ section }) => (
          <Text
            accessibilityRole="header"
            style={[styles.day, { color: colors.text, borderBottomColor: colors.border }]}>
            {section.title}
          </Text>
        )}
        renderItem={({ item }) => <AuditRow entry={item} />}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <View style={styles.header}>
            <Text style={{ color: colors.textMuted }}>
              Todo lo que pasa en tu negocio: quién hizo qué, cuándo y qué cambió. Toca un registro para ver el antes y
              el después.
            </Text>
            <Button
              title={active > 0 ? `Filtros (${active})` : 'Filtros'}
              variant="outline"
              onPress={() => setEditing(true)}
            />
            {entries.length > 0 && failed}
          </View>
        }
        refreshing={logs.isRefetching && !logs.isFetchingNextPage}
        onRefresh={() => void logs.refetch()}
        ListEmptyComponent={
          logs.isPending ? (
            <ActivityIndicator color={colors.primary} style={styles.loading} />
          ) : (
            failed || (
              <Text style={[styles.empty, { color: colors.textMuted }]}>
                {active > 0 ? 'No hay registros con estos filtros' : 'Todavía no hay registros en la Bitácora'}
              </Text>
            )
          )
        }
        ListFooterComponent={
          logs.isFetchingNextPage ? (
            <ActivityIndicator color={colors.primary} style={styles.loading} />
          ) : logs.hasNextPage && !logs.isFetchNextPageError ? (
            <View style={styles.more}>
              <Button title="Cargar más" variant="outline" onPress={() => void logs.fetchNextPage()} />
            </View>
          ) : undefined
        }
      />
      {editing && (
        <AuditFiltersSheet
          value={filters}
          onClose={() => setEditing(false)}
          onApply={(next) => {
            setFilters(next);
            setEditing(false);
          }}
        />
      )}
    </>
  );
}

function AuditRow({ entry }: { entry: AuditLogEntry }) {
  const colors = useColors();
  const label = eventLabelOf(entry);
  const who = whoOf(entry);
  const at = time.format(new Date(entry.createdAt));

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${who}, ${at}`}
      onPress={() => router.push({ pathname: '/audit/[id]', params: { id: entry.id } })}
      style={[styles.row, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.line}>
        <Text style={[styles.event, { color: colors.text }]}>{label}</Text>
        <Text style={[styles.small, { color: colors.textMuted }]}>{at}</Text>
      </View>
      <Text style={[styles.small, { color: colors.textMuted }]}>{who}</Text>
      {entry.themeLabel && <Text style={[styles.badge, { color: colors.primary }]}>{entry.themeLabel}</Text>}
      {entry.description !== '' && <Text style={[styles.small, { color: colors.text }]}>{entry.description}</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  list: { padding: 16, gap: 8, flexGrow: 1, width: '100%', maxWidth: 432, alignSelf: 'center' },
  header: { gap: 12, paddingBottom: 8 },
  day: { fontSize: 15, fontWeight: '600', textTransform: 'capitalize', borderBottomWidth: 1, paddingTop: 12, paddingBottom: 4, marginBottom: 8 },
  row: { borderWidth: 1, borderRadius: radius.card, padding: 12, gap: 4, marginBottom: 8 },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  event: { fontSize: 15, fontWeight: '600', flexShrink: 1 },
  small: { fontSize: 13 },
  badge: { fontSize: 13, fontWeight: '600' },
  loading: { padding: 24 },
  empty: { textAlign: 'center', padding: 24, fontSize: 14 },
  message: { paddingVertical: 8, gap: 12 },
  more: { paddingVertical: 8 },
});
