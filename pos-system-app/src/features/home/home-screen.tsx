import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { askReceivableAgain, useAccountsReceivable } from '@/features/accounts-receivable/use-accounts-receivable';
import { refreshPayablesSummary, usePayablesSummary } from '@/features/accounts-payable/use-accounts-payable';
import { refreshLoansSummary, useLoansSummary } from '@/features/loans/use-loans';
import { Notice } from '@/features/expenses/notice';
import { HomeReminder } from '@/features/notices/home-reminder';
import { refreshNotices } from '@/features/notices/use-notices';
import { retryMe, useKnownMe } from '@/features/session/app-session';
import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { BelowCost } from './below-cost';
import { HomeLoans } from './home-loans';
import { HomePayables } from './home-payables';
import { HomeReceivable } from './home-receivable';
import { Indicators } from './indicators';
import { StockAlerts } from './stock-alerts';
import { StoreSelector, type StoreChoice } from './store-selector';
import { CashStatus } from './cash-status';
import { SalesChart } from './sales-chart';
import { TopProducts } from './top-products';
import { refreshDashboard, useBelowCost, useCashStatus, useKpis, useStockAlerts } from './use-dashboard';

const timeOfDay = new Intl.DateTimeFormat('es-CO', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Bogota' });

export function HomeScreen() {
  const colors = useColors();
  const me = useKnownMe();
  const owner = me?.role === 'OWNER';
  const [store, setStore] = useState<StoreChoice | null>(null);
  const kpis = useKpis(store?.id ?? null);
  const alerts = useStockAlerts(store?.id ?? null);
  const cash = useCashStatus(store?.id ?? null);
  const belowCost = useBelowCost(owner);
  const payables = usePayablesSummary(owner);
  const loans = useLoansSummary(owner);
  const rereadReceivable = useCallback(() => void askReceivableAgain(), []);
  const receivable = useAccountsReceivable({ storeId: owner ? (store?.id ?? null) : null, search: '' });

  useFocusEffect(refreshDashboard);
  useFocusEffect(refreshPayablesSummary);
  useFocusEffect(refreshLoansSummary);
  useFocusEffect(rereadReceivable);
  useFocusEffect(refreshNotices);

  const fetching = kpis.isFetching || alerts.isFetching || cash.isFetching;
  const error = kpis.error ?? alerts.error;
  const ready = kpis.data !== undefined && alerts.data !== undefined;
  const updatedAt = Math.min(kpis.dataUpdatedAt, alerts.dataUpdatedAt);

  const retry = () => {
    retryMe();
    refreshDashboard();
    refreshPayablesSummary();
    refreshLoansSummary();
    rereadReceivable();
  };

  const failure = error && (
    <View style={styles.failure}>
      <Text accessibilityRole="alert" style={[styles.failureText, { color: colors.destructive }]}>
        {failureOf(error)}
      </Text>
      <Button title="Reintentar" loading={fetching} onPress={retry} />
    </View>
  );

  return (
    <View style={styles.fill}>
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
            {owner && <HomeReminder />}
            <HomeReceivable query={receivable} announced={Boolean(error)} />
            {owner && <HomeLoans query={loans} announced={Boolean(error)} />}
            {owner && <HomePayables query={payables} announced={Boolean(error)} />}
            {owner && <BelowCost query={belowCost} announced={Boolean(error)} />}
            <SalesChart storeId={store?.id ?? null} announced={Boolean(error)} />
            <TopProducts storeId={store?.id ?? null} announced={Boolean(error)} />
            <CashStatus query={cash} announced={Boolean(error)} />
            <StockAlerts key={store?.id ?? 'all'} alerts={alerts.data} />
          </>
        ) : (
          !error && <Loading />
        )}
      </ScrollView>
    <Notice />
    </View>
  );
}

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
      <View style={block(260)} />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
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
