import type { Expense } from '@pos/dto-types';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { ActivityIndicator, Pressable, SectionList, StyleSheet, Text, View } from 'react-native';

import { OwnerOnly } from '@/features/audit/owner-only';
import { dayKey } from '@/features/audit/format';
import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { ExpenseFiltersSheet, NO_FILTERS, NO_STORE, queryOf, type ExpenseFilters } from './expense-filters';
import { dayTitle, expenseMoney, expensesCount, PERIODS, rangeText, WHOLE_BUSINESS } from './format';
import { Notice } from './notice';
import { rememberExpense, useExpenseCategories, useExpenses, useExpenseStores } from './use-expenses';

export function ExpensesScreen() {
  return (
    <OwnerOnly>
      <ExpenseList />
    </OwnerOnly>
  );
}

function byDay(expenses: Expense[], today: string) {
  const days: { day: string; title: string; data: Expense[] }[] = [];
  for (const expense of expenses) {
    const last = days.at(-1);
    if (last?.day === expense.expenseDate) last.data.push(expense);
    else days.push({ day: expense.expenseDate, title: dayTitle(expense.expenseDate, today), data: [expense] });
  }
  return days;
}

function ExpenseList() {
  const colors = useColors();
  const asked = useLocalSearchParams<{ from?: string; to?: string; storeId?: string }>();
  const [filters, setFilters] = useState<ExpenseFilters>(() =>
    asked.from && asked.to
      ? { ...NO_FILTERS, period: 'custom', from: asked.from, to: asked.to, storeId: asked.storeId ?? null }
      : NO_FILTERS,
  );
  const [editing, setEditing] = useState(false);
  const today = dayKey(new Date());
  const range = queryOf(filters, today);
  const list = useExpenses(range);
  const categories = useExpenseCategories();
  const stores = useExpenseStores();
  const expenses = list.data?.pages.flatMap((page) => page.data) ?? [];
  const summary = list.data?.pages.at(-1)?.summary;

  const chips: { label: string; clear: Partial<ExpenseFilters> }[] = [];
  if (range.from !== today || range.to !== today) {
    chips.push({
      label: PERIODS.find((period) => period.value === filters.period)?.label ?? 'Rango',
      clear: { period: 'today', from: '', to: '' },
    });
  }
  if (filters.categoryId) {
    chips.push({
      label: categories.data?.find((category) => category.id === filters.categoryId)?.name ?? 'Categoría',
      clear: { categoryId: null },
    });
  }
  if (filters.storeId) {
    chips.push({
      label:
        filters.storeId === NO_STORE
          ? WHOLE_BUSINESS
          : (stores.data?.find((store) => store.id === filters.storeId)?.name ?? 'Tienda'),
      clear: { storeId: null },
    });
  }
  const filtered = chips.length > 0;

  const failed = list.error && (
    <View style={styles.message}>
      <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
        No se pudieron cargar los gastos. {failureOf(list.error)}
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
      <Stack.Screen options={{ headerRight: () => <CategoriesLink /> }} />
      <SectionList
        accessibilityLabel="Gastos"
        sections={byDay(expenses, today)}
        keyExtractor={(item) => item.id}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={styles.list}
        renderSectionHeader={({ section }) => (
          <Text accessibilityRole="header" style={[styles.day, { color: colors.textMuted }]}>
            {section.title}
          </Text>
        )}
        renderItem={({ item, index, section }) => (
          <ExpenseRow expense={item} first={index === 0} last={index === section.data.length - 1} />
        )}
        ListHeaderComponent={
          <View style={styles.header}>
            <Text style={{ color: colors.textMuted }}>
              Lo que pagaste por operar tu negocio. No sale de la caja.
            </Text>
            <Button title="Registrar gasto" onPress={() => router.push('/expenses/new')} />
            <View style={styles.line}>
              <Button
                title={filtered ? `Filtrar (${chips.length})` : 'Filtrar'}
                variant="outline"
                onPress={() => setEditing(true)}
              />
              <Text style={[styles.range, { color: colors.textMuted }]}>{rangeText(range, today)}</Text>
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
            {summary && (
              <View style={[styles.total, { borderColor: colors.border, backgroundColor: colors.card }]}>
                <View style={styles.shrink}>
                  <Text style={{ color: colors.textMuted }}>{filtered ? 'Total de lo filtrado' : 'Total de hoy'}</Text>
                  <Text style={[styles.amount, { color: colors.text }]}>{expenseMoney.format(summary.total)}</Text>
                </View>
                <Text style={{ color: colors.textMuted }}>{expensesCount(summary.count)}</Text>
              </View>
            )}
            {expenses.length > 0 && failed}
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
                  {filtered ? 'No hay gastos con estos filtros.' : 'No has registrado gastos hoy.'}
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
        <ExpenseFiltersSheet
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

function CategoriesLink() {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Categorías"
      onPress={() => router.push('/expenses/categories')}
      style={styles.link}>
      <SymbolView name={{ ios: 'tag', android: 'sell', web: 'sell' }} tintColor={colors.primary} size={18} />
      <Text style={[styles.linkText, { color: colors.primary }]}>Categorías</Text>
    </Pressable>
  );
}

function ExpenseRow({ expense, first, last }: { expense: Expense; first: boolean; last: boolean }) {
  const colors = useColors();
  const where = `${expense.paymentMethod.name} · ${expense.store?.name ?? WHOLE_BUSINESS}`;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[expense.category.name, expenseMoney.format(expense.amount), where, expense.notes]
        .filter(Boolean)
        .join(', ')}
      onPress={() => {
        rememberExpense(expense);
        router.push({ pathname: '/expenses/[id]', params: { id: expense.id } });
      }}
      style={[
        styles.row,
        { backgroundColor: colors.card, borderColor: colors.border },
        first && styles.firstRow,
        last && styles.lastRow,
      ]}>
      <View style={styles.line}>
        <Text style={[styles.category, { color: colors.text }]}>{expense.category.name}</Text>
        <Text style={[styles.category, { color: colors.text }]}>{expenseMoney.format(expense.amount)}</Text>
      </View>
      <Text style={[styles.small, { color: colors.textMuted }]}>{where}</Text>
      {expense.notes && <Text style={[styles.small, { color: colors.text }]}>{expense.notes}</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  link: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44 },
  linkText: { fontSize: 15 },
  list: { padding: 16, paddingBottom: 80, width: '100%', maxWidth: 480, alignSelf: 'center' },
  header: { gap: 12 },
  line: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  range: { fontSize: 13 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 36, justifyContent: 'center', borderWidth: 1, borderRadius: 18, paddingHorizontal: 12 },
  total: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    borderWidth: 1,
    borderRadius: radius.card,
    padding: 14,
  },
  shrink: { flexShrink: 1 },
  amount: { fontSize: 22, fontWeight: '700' },
  day: { fontSize: 13, fontWeight: '600', paddingTop: 16, paddingBottom: 8 },
  row: { borderWidth: 1, borderTopWidth: 0, padding: 14, gap: 2 },
  firstRow: { borderTopWidth: 1, borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card },
  lastRow: { borderBottomLeftRadius: radius.card, borderBottomRightRadius: radius.card },
  category: { fontSize: 15, fontWeight: '600', flexShrink: 1 },
  small: { fontSize: 13 },
  loading: { padding: 24 },
  empty: { borderWidth: 1, borderRadius: radius.card, padding: 24, gap: 12, marginTop: 12 },
  centered: { textAlign: 'center' },
  message: { paddingVertical: 8, gap: 12 },
  more: { paddingVertical: 8 },
});
