import type { SaleSummary } from '@pos/dto-types';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Pressable, StyleSheet, Text, View } from 'react-native';

import { PendingSalesSection } from '@/features/pending-sales/pending-sales-section';
import { useMe } from '@/features/session/app-session';
import { failureOf } from '@/features/shift/failure';
import { dateTime, money } from '@/features/shift/format';
import { parseDay } from '@/features/shift/parse-day';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { writtenOffSaleText } from '@/features/accounts-receivable/write-off';
import { day, isWrittenOff, statusLabel } from './format';
import { OverdueCard } from './overdue-card';
import { overdueCardState } from './overdue-summary';
import { NO_FILTERS, SaleFilters } from './sale-filters';
import { PAGE_SIZE, useSales, useStores } from './use-sales';

export function SalesScreen() {
  const colors = useColors();
  const { data: me } = useMe();
  const owner = me?.role === 'OWNER';
  const stores = useStores(owner);
  const [filters, setFilters] = useState(NO_FILTERS);
  const from = parseDay(filters.from);
  const to = parseDay(filters.to);
  const sales = useSales({ status: filters.status, from, to, storeId: filters.storeId });
  const items = sales.data?.pages.flatMap((page) => page.data) ?? [];
  const overdue = sales.data?.pages[0]?.overdue;
  const storeName = owner ? stores.data?.find((store) => store.id === filters.storeId)?.name : me?.store?.name;
  const totalFailed = filters.status === 'OVERDUE' && sales.isError && !sales.isFetchNextPageError;
  const filtered = Boolean(filters.status || from || to || filters.storeId);

  const failed = sales.error && (
    <View style={styles.message}>
      <Text accessibilityRole="alert" style={[styles.text, { color: colors.destructive }]}>
        {failureOf(sales.error)}
      </Text>
      <Button
        title="Reintentar"
        loading={sales.isFetching}
        onPress={() => void (sales.isFetchNextPageError ? sales.fetchNextPage() : sales.refetch())}
      />
    </View>
  );

  return (
    <KeyboardAvoidingView behavior="padding" style={[styles.fill, { backgroundColor: colors.page }]}>
      <FlatList
        accessibilityLabel="Lista de ventas"
        data={items}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => <SaleRow sale={item} />}
        ListHeaderComponent={
          <View>
            <PendingSalesSection />
            <SaleFilters value={filters} onChange={setFilters} />
            {filters.status === 'OVERDUE' && (
              <OverdueCard
                summary={overdue}
                state={overdueCardState({
                  isPending: sales.isPending,
                  isPlaceholderData: sales.isPlaceholderData,
                  isError: sales.isError,
                  isFetchNextPageError: sales.isFetchNextPageError,
                  hasData: Boolean(sales.data),
                  overdue,
                })}
                onRetry={() => void sales.refetch()}
                retrying={sales.isFetching}
                storeName={storeName}
                ownStore={!owner}
              />
            )}
            {items.length > 0 && !totalFailed && failed}
          </View>
        }
        contentContainerStyle={styles.list}
        initialNumToRender={PAGE_SIZE}
        keyboardShouldPersistTaps="handled"
        onEndReachedThreshold={0.5}
        onEndReached={() => {
          if (sales.hasNextPage && !sales.isFetchingNextPage && !sales.isError) void sales.fetchNextPage();
        }}
        refreshing={sales.isRefetching && !sales.isFetchingNextPage}
        onRefresh={() => void sales.refetch()}
        ListEmptyComponent={
          sales.isPending ? (
            <ActivityIndicator color={colors.primary} style={styles.loading} />
          ) : (
            failed || (
              <Text style={[styles.empty, { color: colors.textMuted }]}>
                {filtered ? 'No hay ventas con esos filtros' : 'Todavía no hay ventas'}
              </Text>
            )
          )
        }
        ListFooterComponent={
          sales.isFetchingNextPage ? <ActivityIndicator color={colors.primary} style={styles.loading} /> : undefined
        }
      />
    </KeyboardAvoidingView>
  );
}

function SaleRow({ sale }: { sale: SaleSummary }) {
  const colors = useColors();
  const { data: me } = useMe();
  const status = statusLabel(sale);
  const total = money.format(sale.total);
  const statusColor = sale.overdue ? colors.destructive : sale.status === 'CREDIT' && !isWrittenOff(sale) ? colors.primary : colors.textMuted;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Venta ${sale.saleNumber}, ${status}, ${total}`}
      onPress={() => router.push({ pathname: '/sales/[id]', params: { id: sale.id } })}
      style={[styles.row, { backgroundColor: colors.card, borderColor: sale.overdue ? colors.destructive : colors.border }]}>
      <View style={styles.line}>
        <Text style={[styles.number, { color: colors.text }]}>{sale.saleNumber}</Text>
        <Text style={[styles.number, { color: colors.text }]}>{total}</Text>
      </View>
      <Text style={[styles.small, { color: colors.textMuted }]}>
        {dateTime.format(new Date(sale.saleDate))} · {sale.customer?.name ?? 'Sin cliente'}
      </Text>
      {me?.role === 'OWNER' && <Text style={[styles.small, { color: colors.textMuted }]}>{sale.store.name}</Text>}
      {sale.approvedWithoutStock && <Text style={[styles.badge, { color: colors.primary }]}>Aprobada sin stock</Text>}
      <View style={styles.line}>
        <Text style={[styles.badge, { color: statusColor }]}>{status}</Text>
        {sale.status === 'CREDIT' && sale.balance > 0 && !sale.writeOff && (
          <Text style={[styles.small, { color: colors.text }]}>Debe {money.format(sale.balance)}</Text>
        )}
      </View>
      {sale.writeOff && sale.status !== 'CANCELLED' && (
        <Text style={[styles.small, { color: colors.textMuted }]}>{writtenOffSaleText(sale.writeOff)}</Text>
      )}
      {sale.overdue && sale.dueDate && (
        <Text style={[styles.small, { color: colors.destructive }]}>Venció el {day(sale.dueDate)}</Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  list: { padding: 16, gap: 8, flexGrow: 1, width: '100%', maxWidth: 432, alignSelf: 'center' },
  row: { borderWidth: 1, borderRadius: radius.card, padding: 12, gap: 4 },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  number: { fontSize: 15, fontWeight: '600' },
  small: { fontSize: 13 },
  badge: { fontSize: 13, fontWeight: '600' },
  loading: { padding: 24 },
  empty: { textAlign: 'center', padding: 24, fontSize: 14 },
  message: { paddingVertical: 8, gap: 12 },
  text: { fontSize: 14 },
});
