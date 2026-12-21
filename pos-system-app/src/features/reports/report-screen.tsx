import { useQuery } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { StoreSelector, type StoreChoice } from '@/features/home/store-selector';
import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { RangeFilter } from './range-filter';
import type { Report, ReportDefinition, ReportQuery } from './report-definition';
import { dayLabel, periodDays, rangeLabel, todayKey, type Period } from './report-range';
import { useExcelExport } from './use-excel-export';

export function defineReport<Data>(definition: ReportDefinition<Data>): Report {
  const { slug, title, description } = definition;
  const Screen = () => <ReportScreen report={definition} />;
  return { slug, title, description, Screen };
}

function ReportScreen<Data>({ report }: { report: ReportDefinition<Data> }) {
  const colors = useColors();
  const [today, setToday] = useState(() => todayKey());
  const initial = report.period ?? 'month';
  const byStore = report.store ?? true;
  const [period, setPeriod] = useState<Period>(initial || 'month');
  const [store, setStore] = useState<StoreChoice | null>(null);

  const days = periodDays(period, today);
  const query: ReportQuery = { ...days, ...(store ? { storeId: store.id } : {}) };
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ['reports', report.slug, query],
    queryFn: () => report.read(query),
  });
  const excel = useExcelExport(report, query);

  const refresh = () => {
    setToday(todayKey());
    void refetch();
  };

  return (
    <>
      <Stack.Screen
        options={{
          headerRight: () => (
            <ExportButton
              busy={excel.exporting}
              disabled={data === undefined || isFetching || excel.exporting}
              onPress={excel.start}
            />
          ),
        }}
      />
      <ScrollView
        testID="report"
        style={{ backgroundColor: colors.page }}
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={data !== undefined && isFetching} onRefresh={refresh} />}>
        <View style={styles.heading}>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
            {report.title}
          </Text>
          <Text style={[styles.description, { color: colors.textMuted }]}>{report.description}</Text>
        </View>
        {initial === false ? (
          <Text style={[styles.days, { color: colors.textMuted }]}>{`Stock de hoy, ${dayLabel(today)} · todas las tiendas`}</Text>
        ) : (
          <RangeFilter
            period={period}
            days={days}
            today={today}
            onChange={(next) => {
              excel.cancel();
              setToday(todayKey());
              setPeriod(next);
            }}
          />
        )}
        {initial !== false && (
          <View style={styles.store}>
            {byStore && (
              <StoreSelector
                selected={store}
                onSelect={(next) => {
                  excel.cancel();
                  setStore(next);
                }}
              />
            )}
            <Text style={[styles.days, { color: colors.textMuted }]}>{rangeLabel(days)}</Text>
          </View>
        )}

        {excel.failure && (
          <View style={[styles.failure, { backgroundColor: colors.card, borderColor: colors.destructive }]}>
            <Text accessibilityRole="alert" style={[styles.failureText, { color: colors.destructive }]}>
              {excel.failure}
            </Text>
            <View style={styles.actions}>
              <View style={styles.grow}>
                <Button title={error ? 'Reintentar exportar' : 'Reintentar'} onPress={excel.start} />
              </View>
              <Button title="Cerrar" variant="outline" onPress={excel.cancel} />
            </View>
          </View>
        )}
        {error && (
          <View style={styles.unread}>
            <Text accessibilityRole="alert" style={[styles.failureText, { color: colors.destructive }]}>
              {failureOf(error)}
            </Text>
            <Button title="Reintentar" loading={isFetching} onPress={refresh} />
          </View>
        )}

        {data === undefined ? !error && <Loading /> : report.isEmpty(data) ? (
          <Empty dated={initial !== false} byStore={byStore} />
        ) : (
          <report.Content data={data} query={query} />
        )}
      </ScrollView>
    </>
  );
}

function ExportButton({ busy, disabled, onPress }: { busy: boolean; disabled: boolean; onPress: () => void }) {
  const colors = useColors();
  const color = disabled ? colors.textMuted : colors.successText;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Exportar"
      accessibilityState={{ disabled, busy }}
      disabled={disabled}
      hitSlop={8}
      onPress={onPress}
      style={[styles.export, disabled && styles.dimmed]}>
      {busy ? (
        <ActivityIndicator size="small" color={color} />
      ) : (
        <SymbolView name={{ ios: 'square.and.arrow.up', android: 'ios_share' }} tintColor={color} size={18} />
      )}
      <Text style={[styles.exportText, { color }]}>Exportar</Text>
    </Pressable>
  );
}

function Loading() {
  const colors = useColors();
  const block = (height: number) => [styles.block, { height, backgroundColor: colors.border }];
  return (
    <View accessible accessibilityLabel="Cargando el reporte" accessibilityState={{ busy: true }} style={styles.loading}>
      <View style={styles.pair}>
        <View style={[block(78), styles.grow]} />
        <View style={[block(78), styles.grow]} />
      </View>
      <View style={block(230)} />
      <View style={block(200)} />
    </View>
  );
}

function Empty({ dated, byStore }: { dated: boolean; byStore: boolean }) {
  const colors = useColors();
  return (
    <View style={[styles.empty, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <SymbolView name={{ ios: 'chart.bar', android: 'bar_chart' }} tintColor={colors.textMuted} size={36} />
      <Text style={[styles.emptyTitle, { color: colors.text }]}>
        {dated ? 'No hay datos en este período' : 'No hay datos de inventario'}
      </Text>
      <Text style={[styles.emptyText, { color: colors.textMuted }]}>
        {!dated ? 'No hay productos activos.' : byStore ? 'Prueba con otras fechas u otra tienda.' : 'Prueba con otras fechas.'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 12 },
  heading: { gap: 4 },
  title: { fontSize: 22, fontWeight: '700' },
  description: { fontSize: 13, lineHeight: 20 },
  store: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  days: { fontSize: 13 },
  failure: { borderWidth: 1, borderRadius: radius.card, padding: 14, gap: 12 },
  failureText: { fontSize: 14, lineHeight: 20 },
  unread: { gap: 8 },
  actions: { flexDirection: 'row', gap: 8 },
  grow: { flex: 1 },
  export: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44 },
  exportText: { fontSize: 16 },
  dimmed: { opacity: 0.6 },
  loading: { gap: 12 },
  pair: { flexDirection: 'row', gap: 12 },
  block: { borderRadius: radius.card },
  empty: { borderWidth: 1, borderRadius: radius.card, paddingVertical: 32, paddingHorizontal: 16, alignItems: 'center', gap: 8 },
  emptyTitle: { fontSize: 16, fontWeight: '600', textAlign: 'center' },
  emptyText: { fontSize: 14, textAlign: 'center' },
});
