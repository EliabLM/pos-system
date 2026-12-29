import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Notice } from '@/features/expenses/notice';
import { StoreSelector, type StoreChoice } from '@/features/home/store-selector';
import { useSettled } from '@/features/products/use-products';
import { purchaseMoney } from '@/features/purchases/purchase-payments';
import { useExcelExport } from '@/features/reports/use-excel-export';
import { useStores } from '@/features/sales/use-sales';
import { api, useKnownRole } from '@/features/session/app-session';
import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { Pill } from '../accounts-payable/payables-ui';
import {
  customerName,
  footerText,
  rowSubtitle,
  totalHint,
  visibleRows,
  WITHOUT_CUSTOMER,
  WITHOUT_CUSTOMER_TARGET,
  type ReceivableFilter,
} from './figures';
import { askReceivableAgain, useAccountsReceivable } from './use-accounts-receivable';
import { useWrittenOff } from './use-write-off';
import { writtenOffCards, writtenOffEmpty, writtenOffFooter, writtenOffRowNote, writtenOffRowTitle } from './write-off';

const FILTERS: { value: ReceivableFilter; label: string }[] = [
  { value: 'ALL', label: 'Todos' },
  { value: 'OVERDUE', label: 'Vencidos' },
  { value: 'LOST', label: 'Perdidos' },
];

const excelSourceOf = (storeId: string | null) => ({
  slug: 'cuentas-por-cobrar',
  excel: (_query: unknown, signal: AbortSignal) =>
    api.GET('/api/v1/accounts-receivable/export', { params: { query: storeId ? { storeId } : {} }, parseAs: 'arrayBuffer', signal }),
});

const lostExcelSourceOf = (storeId: string | null) => ({
  slug: 'saldos-perdidos',
  excel: (_query: unknown, signal: AbortSignal) =>
    api.GET('/api/v1/accounts-receivable/written-off/export', { params: { query: storeId ? { storeId } : {} }, parseAs: 'arrayBuffer', signal }),
});

type Item = { type: 'customer'; row: Row } | { type: 'lost'; row: LostItem };
type LostItem = NonNullable<ReturnType<typeof useWrittenOff>['data']>['rows'][number];

export function AccountsReceivableScreen() {
  const colors = useColors();
  const owner = useKnownRole() === 'OWNER';
  const { filtro, storeId: askedStore } = useLocalSearchParams<{ filtro?: string; storeId?: string }>();
  const [store, setStore] = useState<StoreChoice | null>(askedStore ? { id: askedStore, name: '' } : null);
  const [typed, setTyped] = useState('');
  const stores = useStores(store !== null && store.name === '');
  const chosen = store && !store.name ? { id: store.id, name: stores.data?.find((one) => one.id === store.id)?.name ?? 'Tienda elegida' } : store;
  const [filter, setFilter] = useState<ReceivableFilter>(filtro === 'perdidos' ? 'LOST' : 'ALL');
  const search = useSettled(typed.trim());
  const storeId = owner ? (store?.id ?? null) : null;
  const receivable = useAccountsReceivable({ storeId, search });
  const reread = useCallback(() => void askReceivableAgain(), []);
  useFocusEffect(reread);
  const lost = useWrittenOff({ storeId, search });
  const showingLost = filter === 'LOST';
  const excel = useExcelExport(showingLost ? lostExcelSourceOf(storeId) : excelSourceOf(storeId), { from: '', to: '' });

  const data = receivable.data;
  const error = receivable.error;
  const switching = receivable.isPlaceholderData;
  const controlsInUse = storeId !== null || search !== '';
  const sameScope = !owner || (data?.store?.id ?? null) === storeId;
  const owesNothing = !!data && !switching && data.summary.customers === 0 && !controlsInUse;
  const rows = data && !switching ? visibleRows(data.customers, filter) : [];
  const total = data ? (filter === 'OVERDUE' ? data.summary.overdueCustomers : data.summary.customers) : 0;
  const lostData = lost.data;
  const lostSwitching = lost.isPlaceholderData;
  const lostRows = lostData && !lostSwitching ? lostData.rows : [];
  const hasLost = (lostData?.summary.count ?? 0) > 0;
  const items: Item[] = showingLost
    ? lostRows.map((row) => ({ type: 'lost', row }))
    : rows.map((row) => ({ type: 'customer', row }));
  const canShare = showingLost ? hasLost : !!data && data.summary.customers > 0;

  if (receivable.isPending && !error && !data) {
    return (
      <View style={[styles.fill, styles.center, { backgroundColor: colors.page }]}>
        <ActivityIndicator accessibilityLabel="Cargando cuentas por cobrar" color={colors.primary} />
      </View>
    );
  }

  const failure = error && (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
        {failureOf(error)}
      </Text>
      <Button title="Reintentar" loading={receivable.isFetching} onPress={() => void receivable.refetch()} />
    </View>
  );

  if (!data && !controlsInUse) return <View style={[styles.fill, styles.message, { backgroundColor: colors.page }]}>{failure}</View>;
  if (owesNothing && !hasLost && lost.isPending && !lost.isError) {
    return (
      <View style={[styles.fill, styles.center, { backgroundColor: colors.page }]}>
        <ActivityIndicator accessibilityLabel="Cargando cuentas por cobrar" color={colors.primary} />
      </View>
    );
  }
  if (owesNothing && !hasLost) {
    return (
      <View style={[styles.fill, styles.message, { backgroundColor: colors.page }]}>
        {failure}
        {lost.isError && (
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
              No se pudieron leer los saldos perdidos. {failureOf(lost.error)}
            </Text>
            <Button title="Reintentar" loading={lost.isFetching} onPress={() => void lost.refetch()} />
          </View>
        )}
        <Empty />
        {owner && <NewOpeningBalance />}
        <Notice />
      </View>
    );
  }
  return (
    <View style={[styles.fill, { backgroundColor: colors.page }]}>
      <Stack.Screen
        options={{
          headerRight:
            canShare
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
        accessibilityLabel={showingLost ? 'Saldos perdidos' : 'Clientes con saldo'}
        data={items}
        keyExtractor={(item) => (item.type === 'lost' ? `${item.row.kind}-${item.row.id}` : (item.row.customer?.id ?? WITHOUT_CUSTOMER_TARGET))}
        renderItem={({ item, index }) =>
          item.type === 'lost' ? (
            <LostCustomerRow row={item.row} first={index === 0} last={index === items.length - 1} />
          ) : (
            <CustomerRow row={item.row} first={index === 0} last={index === items.length - 1} />
          )
        }
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        refreshing={(showingLost ? lost.isRefetching && !lostSwitching : receivable.isRefetching && !switching)}
        onRefresh={reread}
        ListHeaderComponent={
          <View style={styles.header}>
            {excel.failure && (
              <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
                {excel.failure}
              </Text>
            )}
            {!showingLost && failure}
            {showingLost && lost.isError && (
              <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
                  {failureOf(lost.error)}
                </Text>
                <Button title="Reintentar" loading={lost.isFetching} onPress={() => void lost.refetch()} />
              </View>
            )}
            {!showingLost && data && !error && sameScope && !switching && <Figures data={data} />}
            {showingLost && lostData && !lost.isError && !lostSwitching && hasLost && <LostFigures summary={lostData.summary} />}
            {!owner && data?.store && (
              <View style={styles.notice}>
                <SymbolView name={{ ios: 'storefront', android: 'storefront' }} tintColor={colors.textMuted} size={18} />
                <Text style={[styles.noticeText, { color: colors.text }]}>
                  Ves solo lo que deben en <Text style={styles.bold}>{data.store.name}</Text>.
                </Text>
              </View>
            )}
            <TextInput
              accessibilityLabel="Buscar cliente"
              autoCapitalize="none"
              autoCorrect={false}
              clearButtonMode="while-editing"
              placeholder="Nombre, documento o teléfono"
              placeholderTextColor={colors.textMuted}
              returnKeyType="search"
              maxLength={100}
              value={typed}
              onChangeText={setTyped}
              style={[styles.search, { borderColor: colors.border, backgroundColor: colors.card, color: colors.text }]}
            />
            {owner && (
              <View style={styles.storeLine}>
                <StoreSelector selected={chosen} onSelect={setStore} />
              </View>
            )}
            <View style={styles.chips}>
              {FILTERS.map(({ value, label }) => {
                const selected = filter === value;
                return (
                  <Pressable
                    key={value}
                    accessibilityRole="button"
                    accessibilityLabel={label}
                    accessibilityState={{ selected }}
                    onPress={() => setFilter(value)}
                    style={[
                      styles.chip,
                      { borderColor: selected ? colors.primary : colors.border, backgroundColor: selected ? colors.accentSoft : colors.card },
                    ]}>
                    <Text style={[styles.chipText, { color: selected ? colors.successText : colors.text }]}>{label}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        }
        ListEmptyComponent={
          showingLost ? (
            lostSwitching || (lost.isFetching && !lostData) ? (
              <ActivityIndicator accessibilityLabel="Cargando saldos perdidos" color={colors.primary} style={styles.none} />
            ) : !lostData || lost.isError ? undefined : (
              <LostEmpty text={writtenOffEmpty({ owner, store: lostData.store, searching: search === '' ? null : search })} />
            )
          ) : switching || (receivable.isFetching && !data) ? (
            <ActivityIndicator accessibilityLabel="Cargando clientes" color={colors.primary} style={styles.none} />
          ) : !data ? undefined : (
            <Text style={[styles.none, { color: colors.textMuted }]}>
              {search !== ''
                ? `Ningún cliente coincide con «${search}».`
                : filter === 'OVERDUE'
                  ? 'Nadie tiene algo vencido.'
                  : data.store
                    ? `Nadie te debe en ${data.store.name}.`
                    : 'Nadie te debe.'}
            </Text>
          )
        }
        ListFooterComponent={
          <View>
            {showingLost && lostData && !lostSwitching && lostRows.length > 0 && (
              <Text style={[styles.footer, { color: colors.textMuted }]}>
                {writtenOffFooter(lostRows.length, lostData.summary.count, owner)}
              </Text>
            )}
            {!showingLost && data && !switching && (
              <Text style={[styles.footer, { color: colors.textMuted }]}>
                {`${footerText({ shown: rows.length, total, store: owner ? data.store : null })} · primero lo vencido, de lo más viejo a lo más nuevo.`}
              </Text>
            )}
            {owner && <NewOpeningBalance />}
          </View>
        }
      />
      <Notice />
    </View>
  );
}

function Figures({ data }: { data: NonNullable<ReturnType<typeof useAccountsReceivable>['data']> }) {
  const colors = useColors();
  const { summary } = data;
  const total = purchaseMoney(summary.total);
  const overdue = purchaseMoney(summary.overdue);
  const upcoming = purchaseMoney(summary.upcoming.amount);
  const late = summary.overdue > 0;
  return (
    <View style={styles.figures}>
      <View
        accessible
        accessibilityLabel={`Total por cobrar: ${total}`}
        style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Text style={[styles.caption, { color: colors.textMuted }]}>Total por cobrar</Text>
        <Text style={[styles.big, { color: colors.text }]}>{total}</Text>
        <Text style={[styles.caption, { color: colors.textMuted }]}>{totalHint(summary, data.store)}</Text>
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
        </View>
        <View
          accessible
          accessibilityLabel={`Próximos 7 días: ${upcoming}`}
          style={[styles.card, styles.half, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.caption, { color: colors.textMuted }]}>Próximos 7 días</Text>
          <Text style={[styles.medium, { color: colors.text }]}>{upcoming}</Text>
        </View>
      </View>
    </View>
  );
}

type Row = NonNullable<ReturnType<typeof useAccountsReceivable>['data']>['customers'][number];

function LostFigures({ summary }: { summary: NonNullable<ReturnType<typeof useWrittenOff>['data']>['summary'] }) {
  const colors = useColors();
  const cards = writtenOffCards(summary);
  return (
    <View style={styles.figures}>
      <View
        accessible
        accessibilityLabel={`${cards.still.label}: ${cards.still.value}`}
        style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Text style={[styles.caption, { color: colors.textMuted }]}>{cards.still.label}</Text>
        <Text style={[styles.big, { color: colors.text }]}>{cards.still.value}</Text>
        <Text style={[styles.caption, { color: colors.textMuted }]}>{cards.still.hint}</Text>
      </View>
      <View style={styles.pair}>
        <View
          accessible
          accessibilityLabel={`${cards.lost.label}: ${cards.lost.value}`}
          style={[styles.card, styles.half, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.caption, { color: colors.textMuted }]}>{cards.lost.label}</Text>
          <Text style={[styles.medium, { color: colors.text }]}>{cards.lost.value}</Text>
        </View>
        <View
          accessible
          accessibilityLabel={`${cards.recovered.label}: ${cards.recovered.value}`}
          style={[styles.card, styles.half, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.caption, { color: colors.textMuted }]}>{cards.recovered.label}</Text>
          <Text style={[styles.medium, { color: colors.successText }]}>{cards.recovered.value}</Text>
        </View>
      </View>
    </View>
  );
}

function LostCustomerRow({ row, first, last }: { row: LostItem; first: boolean; last: boolean }) {
  const colors = useColors();
  const name = row.customer?.name ?? WITHOUT_CUSTOMER;
  const amount = purchaseMoney(row.lost);
  const title = writtenOffRowTitle(row);
  const note = writtenOffRowNote(row);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${name}, perdido ${amount}, ${title.replace(/ · /g, ', ')}, ${note.toLowerCase()}`}
      onPress={() =>
        row.kind === 'SALE'
          ? router.push({ pathname: '/sales/[id]', params: { id: row.id } })
          : router.push({ pathname: '/accounts-receivable/opening/[id]', params: { id: row.id } })
      }
      style={[styles.row, { backgroundColor: colors.card, borderColor: colors.border }, first && styles.first, last && styles.last]}>
      <View style={styles.line}>
        <Text style={[styles.strong, styles.shrink, { color: row.customer ? colors.text : colors.textMuted }]}>{name}</Text>
        <Text style={[styles.strong, { color: colors.text }]}>{amount}</Text>
      </View>
      <View style={styles.line}>
        <Text style={[styles.small, styles.lostTitle, { color: colors.textMuted }]}>{title}</Text>
        <Text style={[styles.small, styles.lostNote, { color: row.recovered > 0 ? colors.successText : colors.textMuted }]}>{note}</Text>
      </View>
    </Pressable>
  );
}

function LostEmpty({ text }: { text: { title: string; hint: string } }) {
  const colors = useColors();
  return (
    <View style={styles.lostEmpty}>
      <Text accessibilityRole="header" style={[styles.emptyTitle, { color: colors.text }]}>
        {text.title}
      </Text>
      <Text style={[styles.centeredText, { color: colors.textMuted }]}>{text.hint}</Text>
    </View>
  );
}

function CustomerRow({ row, first, last }: { row: Row; first: boolean; last: boolean }) {
  const colors = useColors();
  const name = customerName(row.customer);
  const balance = purchaseMoney(row.balance);
  const overdue = purchaseMoney(row.overdue);
  const subtitle = rowSubtitle(row);
  const late = row.overdue > 0;
  const label = [
    name,
    `saldo ${balance}`,
    ...(late ? [`vencido ${overdue}`] : []),
    subtitle.replace(' · ', ', '),
    ...(row.customer && !row.customer.isActive ? ['desactivado'] : []),
  ].join(', ');

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() =>
        router.push({ pathname: '/accounts-receivable/[target]', params: { target: row.customer?.id ?? WITHOUT_CUSTOMER_TARGET } })
      }
      style={[styles.row, { backgroundColor: colors.card, borderColor: colors.border }, first && styles.first, last && styles.last]}>
      <View style={styles.line}>
        <View style={[styles.nameLine, styles.shrink]}>
          <Text style={[styles.strong, styles.shrink, { color: row.customer ? colors.text : colors.textMuted }]}>{name}</Text>
          {row.customer && !row.customer.isActive && <Pill label="Desactivado" tone="plain" />}
        </View>
        <Text style={[styles.strong, { color: colors.text }]}>{balance}</Text>
      </View>
      <View style={styles.line}>
        <Text style={[styles.small, styles.shrink, { color: late ? colors.down : colors.textMuted }]}>{subtitle}</Text>
        {late && <Pill label={`Vencido ${overdue}`} tone="danger" />}
      </View>
    </Pressable>
  );
}

function NewOpeningBalance() {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Anotar saldo inicial"
      onPress={() => router.push('/accounts-receivable/opening/new')}
      style={[styles.add, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <Text style={{ color: colors.text, fontSize: 20 }}>+</Text>
      <Text style={{ color: colors.text, fontSize: 16 }}>Anotar saldo inicial</Text>
    </Pressable>
  );
}

function Empty() {
  const colors = useColors();
  return (
    <View style={[styles.card, styles.centered, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <SymbolView name={{ ios: 'checkmark.circle', android: 'check_circle' }} tintColor={colors.successText} size={40} />
      <Text accessibilityRole="header" style={[styles.emptyTitle, { color: colors.text }]}>
        Ningún cliente te debe
      </Text>
      <Text style={[styles.centeredText, { color: colors.textMuted }]}>
        Cuando vendas a crédito y quede saldo, o anotes un saldo inicial, aparece aquí.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  share: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  center: { alignItems: 'center', justifyContent: 'center' },
  message: { padding: 16, gap: 12, width: '100%', maxWidth: 432, alignSelf: 'center' },
  list: { padding: 16, flexGrow: 1, width: '100%', maxWidth: 432, alignSelf: 'center' },
  header: { gap: 12, paddingBottom: 12 },
  figures: { gap: 12 },
  pair: { flexDirection: 'row', gap: 12 },
  half: { flex: 1 },
  card: { borderWidth: 1, borderRadius: radius.card, padding: 16, gap: 4 },
  centered: { alignItems: 'center', gap: 8, paddingVertical: 24 },
  centeredText: { textAlign: 'center' },
  caption: { fontSize: 13 },
  big: { fontSize: 32, fontWeight: '700' },
  medium: { fontSize: 20, fontWeight: '700' },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  noticeText: { flex: 1, fontSize: 14 },
  bold: { fontWeight: '700' },
  search: { minHeight: 48, borderWidth: 1, borderRadius: radius.control, paddingHorizontal: 12, fontSize: 16 },
  storeLine: { flexDirection: 'row' },
  chips: { flexDirection: 'row', gap: 8 },
  chip: { minHeight: 40, justifyContent: 'center', borderWidth: 1, borderRadius: 20, paddingHorizontal: 14 },
  chipText: { fontSize: 14, fontWeight: '500' },
  row: { borderWidth: 1, borderBottomWidth: 0, padding: 12, gap: 4 },
  first: { borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card },
  last: { borderBottomWidth: 1, borderBottomLeftRadius: radius.card, borderBottomRightRadius: radius.card },
  line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  nameLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  strong: { fontSize: 15, fontWeight: '600' },
  shrink: { flexShrink: 1 },
  small: { fontSize: 13 },
  none: { textAlign: 'center', paddingVertical: 24 },
  footer: { fontSize: 14, paddingTop: 12 },
  add: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, borderWidth: 1, borderRadius: radius.card, marginTop: 16 },
  emptyTitle: { fontSize: 17, fontWeight: '600', textAlign: 'center' },
  lostEmpty: { alignItems: 'center', gap: 8, paddingVertical: 24 },
  lostTitle: { flex: 3 },
  lostNote: { flex: 2, textAlign: 'right' },
});
