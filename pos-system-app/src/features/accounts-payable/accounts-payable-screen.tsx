import { router, Stack, useFocusEffect } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { OwnerOnly } from '@/features/audit/owner-only';
import { purchaseMoney } from '@/features/purchases/purchase-payments';
import { useExcelExport } from '@/features/reports/use-excel-export';
import { api } from '@/features/session/app-session';
import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { countText, dueText, upcomingText } from './figures';
import { Pill } from './payables-ui';
import { askPayablesAgain, usePayableSuppliers, usePayablesSummary } from './use-accounts-payable';

export function AccountsPayableScreen() {
  return (
    <OwnerOnly>
      <Payables />
    </OwnerOnly>
  );
}

const excelSource = {
  slug: 'cuentas-por-pagar',
  excel: (_query: unknown, signal: AbortSignal) =>
    api.GET('/api/v1/accounts-payable/export', { parseAs: 'arrayBuffer', signal }),
};

function Payables() {
  const colors = useColors();
  const summary = usePayablesSummary();
  const suppliers = usePayableSuppliers();
  const excel = useExcelExport(excelSource, { from: '', to: '' });
  const reread = useCallback(() => void askPayablesAgain(), []);
  useFocusEffect(reread);

  const data = summary.data;
  const rows = suppliers.data?.pages.flatMap((page) => page.data) ?? [];
  const error = summary.error ?? suppliers.error;
  const refreshing = summary.isRefetching || (suppliers.isRefetching && !suppliers.isFetchingNextPage);
  const failure = error && (
    <View style={styles.message}>
      <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
        {failureOf(error)}
      </Text>
      <Button
        title="Reintentar"
        loading={summary.isFetching || suppliers.isFetching}
        onPress={() => {
          if (suppliers.isFetchNextPageError) void suppliers.fetchNextPage();
          else reread();
        }}
      />
    </View>
  );
  const loading = (summary.isPending || suppliers.isPending) && !error;

  return (
    <View style={[styles.fill, { backgroundColor: colors.page }]}>
      <Stack.Screen
        options={{
          headerRight:
            data && data.suppliers > 0
              ? () => (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Compartir Excel"
                accessibilityState={{ busy: excel.exporting, disabled: excel.exporting }}
                disabled={excel.exporting}
                hitSlop={8}
                onPress={excel.start}
                style={styles.share}>
                {excel.exporting ? (
                  <ActivityIndicator size="small" color={colors.successText} />
                ) : (
                  <SymbolView name={{ ios: 'square.and.arrow.up', android: 'ios_share' }} tintColor={colors.successText} size={20} />
                )}
              </Pressable>
                )
              : undefined,
        }}
      />
      <FlatList
        accessibilityLabel="Proveedores con saldo"
        data={data ? rows : []}
        keyExtractor={(item) => item.supplier.id}
        renderItem={({ item, index }) => <SupplierRow row={item} first={index === 0} last={index === rows.length - 1} />}
        contentContainerStyle={styles.list}
        onEndReachedThreshold={0.5}
        onEndReached={() => {
          if (suppliers.hasNextPage && !suppliers.isFetchingNextPage && !suppliers.isError) void suppliers.fetchNextPage();
        }}
        refreshing={refreshing}
        onRefresh={reread}
        ListHeaderComponent={
          <View style={styles.header}>
            {excel.failure && (
              <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
                {excel.failure}
              </Text>
            )}
            {data && error && failure}
            {data && data.suppliers > 0 && <Figures data={data} />}
            {data && data.suppliers > 0 && (
              <Text accessibilityRole="header" style={[styles.subtitle, { color: colors.textMuted }]}>
                Proveedores con saldo
              </Text>
            )}
          </View>
        }
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator accessibilityLabel="Cargando cuentas por pagar" color={colors.primary} style={styles.message} />
          ) : !data ? (
            (failure ?? undefined)
          ) : data.suppliers === 0 ? (
            <Empty />
          ) : undefined
        }
        ListFooterComponent={
          data && data.suppliers > 0 ? (
            <View style={styles.footer}>
              {suppliers.isFetchingNextPage && <ActivityIndicator color={colors.primary} />}
              <Text style={{ color: colors.textMuted, fontSize: 14 }}>
                Primero los que tienen algo vencido. Las compras pendientes y las que dicen «Sin datos de pago» no suman.
              </Text>
            </View>
          ) : undefined
        }
      />
    </View>
  );
}

function Figures({ data }: { data: NonNullable<ReturnType<typeof usePayablesSummary>['data']> }) {
  const colors = useColors();
  const total = purchaseMoney(data.total);
  const overdue = purchaseMoney(data.overdue);
  const upcoming = purchaseMoney(data.upcoming.amount);
  const late = data.overdue > 0;
  return (
    <View style={styles.figures}>
      <View
        accessible
        accessibilityLabel={`Total por pagar: ${total}`}
        style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Text style={[styles.caption, { color: colors.textMuted }]}>Total por pagar</Text>
        <Text style={[styles.big, { color: colors.text }]}>{total}</Text>
        <Text style={[styles.caption, { color: colors.textMuted }]}>{`${countText(data.suppliers)} · incluye desactivados`}</Text>
      </View>
      <View style={styles.pair}>
        <View
          accessible
          accessibilityLabel={`Vencido: ${overdue}`}
          style={[
            styles.card,
            styles.half,
            late
              ? { backgroundColor: colors.destructiveWash, borderColor: colors.destructive }
              : { backgroundColor: colors.card, borderColor: colors.border },
          ]}>
          <Text style={[styles.caption, { color: late ? colors.down : colors.textMuted }]}>Vencido</Text>
          <Text style={[styles.medium, { color: late ? colors.down : colors.text }]}>{overdue}</Text>
          <Text style={[styles.caption, { color: colors.textMuted }]}>{late ? countText(data.overdueSuppliers) : 'Nada vencido'}</Text>
        </View>
        <View
          accessible
          accessibilityLabel={`Próximos 7 días: ${upcoming}`}
          style={[styles.card, styles.half, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.caption, { color: colors.textMuted }]}>Próximos 7 días</Text>
          <Text style={[styles.medium, { color: colors.text }]}>{upcoming}</Text>
          <Text style={[styles.caption, { color: colors.textMuted }]}>{upcomingText(data.upcoming)}</Text>
        </View>
      </View>
    </View>
  );
}

type Row = NonNullable<ReturnType<typeof usePayableSuppliers>['data']>['pages'][number]['data'][number];

function SupplierRow({ row, first, last }: { row: Row; first: boolean; last: boolean }) {
  const colors = useColors();
  const balance = purchaseMoney(row.balance);
  const overdue = purchaseMoney(row.overdue);
  const due = dueText(row);
  const label = [
    row.supplier.name,
    balance,
    ...(row.overdue > 0 ? [`vencido ${overdue}`] : []),
    due.charAt(0).toLowerCase() + due.slice(1).replace(' · ', ', '),
    ...(row.supplier.isActive ? [] : ['desactivado']),
  ].join(', ');

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => router.push({ pathname: '/accounts-payable/[supplierId]', params: { supplierId: row.supplier.id } })}
      style={[
        styles.row,
        { backgroundColor: colors.card, borderColor: colors.border },
        first && styles.first,
        last && styles.last,
      ]}>
      <View style={styles.line}>
        <Text style={[styles.strong, styles.shrink, { color: colors.text }]}>{row.supplier.name}</Text>
        <Text style={[styles.strong, { color: colors.text }]}>{balance}</Text>
      </View>
      <View style={styles.line}>
        <Text style={[styles.small, styles.shrink, { color: colors.textMuted }]}>
          {due}
          {!row.supplier.isActive && ' · desactivado'}
        </Text>
        {row.overdue > 0 && <Pill label={`Vencido ${overdue}`} tone="danger" />}
      </View>
    </Pressable>
  );
}

function Empty() {
  const colors = useColors();
  return (
    <View style={styles.empty}>
      <View style={[styles.card, styles.center, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <SymbolView name={{ ios: 'checkmark.circle', android: 'check_circle' }} tintColor={colors.successText} size={40} />
        <Text accessibilityRole="header" style={[styles.emptyTitle, { color: colors.text }]}>
          No le debes nada a ningún proveedor
        </Text>
        <Text style={[styles.centered, { color: colors.textMuted }]}>Cuando recibas una compra y quede debiendo, aparece aquí.</Text>
      </View>
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Text style={[styles.strong, { color: colors.text }]}>¿Ya le debías a alguien antes de usar POS Ágil?</Text>
        <Text style={{ color: colors.text }}>
          1. Si la compra no está en POS Ágil, abre el proveedor y toca <Text style={styles.bold}>Anotar saldo inicial</Text>.
        </Text>
        <Text style={{ color: colors.text }}>
          2. Si la compra ya está y dice <Text style={styles.bold}>Sin datos de pago</Text>, ábrela y toca{' '}
          <Text style={styles.bold}>Todavía la debo</Text>.
        </Text>
        <Button title="Ir a Proveedores" variant="outline" onPress={() => router.push('/settings/suppliers')} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  list: { padding: 16, flexGrow: 1, width: '100%', maxWidth: 432, alignSelf: 'center' },
  header: { gap: 12, paddingBottom: 12 },
  share: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  figures: { gap: 12 },
  pair: { flexDirection: 'row', gap: 12 },
  half: { flex: 1 },
  card: { borderWidth: 1, borderRadius: radius.card, padding: 16, gap: 4 },
  center: { alignItems: 'center', gap: 8, paddingVertical: 24 },
  caption: { fontSize: 13 },
  big: { fontSize: 32, fontWeight: '700' },
  medium: { fontSize: 20, fontWeight: '700' },
  subtitle: { fontSize: 14, fontWeight: '600', paddingTop: 4 },
  row: { borderWidth: 1, borderBottomWidth: 0, padding: 12, gap: 4 },
  first: { borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card },
  last: { borderBottomWidth: 1, borderBottomLeftRadius: radius.card, borderBottomRightRadius: radius.card },
  line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  strong: { fontSize: 15, fontWeight: '600' },
  bold: { fontWeight: '700' },
  shrink: { flexShrink: 1 },
  small: { fontSize: 13 },
  message: { padding: 16, gap: 12 },
  footer: { paddingTop: 12, gap: 8 },
  empty: { gap: 16 },
  emptyTitle: { fontSize: 17, fontWeight: '600', textAlign: 'center' },
  centered: { textAlign: 'center' },
});
