import { useFocusEffect } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { retryMe, useKnownMe } from '@/features/session/app-session';
import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { Indicators } from './indicators';
import { StockAlerts } from './stock-alerts';
import { StoreSelector, type StoreChoice } from './store-selector';
import { refreshDashboard, useKpis, useStockAlerts } from './use-dashboard';

const timeOfDay = new Intl.DateTimeFormat('es-CO', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Bogota' });

/** The first screen of the app: how the day is going and what is running out. */
export function HomeScreen() {
  const colors = useColors();
  const me = useKnownMe();
  const owner = me?.role === 'OWNER';
  const [store, setStore] = useState<StoreChoice | null>(null);
  const kpis = useKpis(store?.id ?? null);
  const alerts = useStockAlerts(store?.id ?? null);

  // Coming back from a product (or from selling) the numbers may be others.
  useFocusEffect(refreshDashboard);

  const fetching = kpis.isFetching || alerts.isFetching;
  const error = kpis.error ?? alerts.error;
  const ready = kpis.data !== undefined && alerts.data !== undefined;
  const updatedAt = Math.min(kpis.dataUpdatedAt, alerts.dataUpdatedAt);

  const retry = () => {
    retryMe();
    refreshDashboard();
  };

  // With data on screen it goes on top of it; without, it is all there is.
  const failure = error && (
    <View style={styles.failure}>
      <Text accessibilityRole="alert" style={[styles.failureText, { color: colors.destructive }]}>
        {failureOf(error)}
      </Text>
      <Button title="Reintentar" loading={fetching} onPress={retry} />
    </View>
  );

  return (
    <ScrollView
      accessibilityLabel="Portada"
      style={{ backgroundColor: colors.page }}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={ready && fetching} onRefresh={retry} />}>
      {failure}
      <View style={styles.header}>
        {owner ? (
          <StoreSelector selected={store} onSelect={setStore} />
        ) : (
          <Text style={[styles.store, { color: colors.text }]}>{me?.store?.name}</Text>
        )}
        {ready && (
          <Text style={[styles.updated, { color: colors.textMuted }]}>
            {fetching ? 'Actualizando…' : `Actualizado a las ${timeOfDay.format(updatedAt)}`}
          </Text>
        )}
      </View>
      {ready ? (
        <>
          <Indicators kpis={kpis.data} />
          {/* Another store starts with its alerts folded again. */}
          <StockAlerts key={store?.id ?? 'all'} alerts={alerts.data} />
        </>
      ) : (
        !error && <Loading />
      )}
    </ScrollView>
  );
}

/** The shape of what is coming. */
function Loading() {
  const colors = useColors();
  const block = (height: number) => [styles.block, { height, backgroundColor: colors.border }];
  return (
    <View accessible accessibilityLabel="Cargando la portada" accessibilityState={{ busy: true }} style={styles.loading}>
      <View style={block(118)} />
      <View style={styles.pair}>
        <View style={[block(96), styles.half]} />
        <View style={[block(96), styles.half]} />
      </View>
      <View style={block(320)} />
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 12 },
  header: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  store: { fontSize: 14, fontWeight: '500', flexShrink: 1 },
  updated: { fontSize: 12 },
  failure: { gap: 8 },
  failureText: { fontSize: 14 },
  loading: { gap: 12 },
  pair: { flexDirection: 'row', gap: 12 },
  half: { flex: 1 },
  block: { borderRadius: radius.card },
});
