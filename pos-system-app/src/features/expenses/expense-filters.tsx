import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Choice } from '@/features/sell/controls';
import { parseDay } from '@/features/shift/parse-day';
import { Button } from '@/ui/button';
import { SelectField } from '@/ui/select';
import { radius, useColors } from '@/ui/theme';
import { expensesCount, PERIODS, periodRange, rangeErrors, typedDay, WHOLE_BUSINESS, type Period } from './format';
import { useExpenseCategories, useExpenses, useExpenseStores, type ExpenseQuery } from './use-expenses';

const ALL = 'all';
export const NO_STORE = 'none';

export interface ExpenseFilters {
  period: Period;
  from: string;
  to: string;
  categoryId: string | null;
  storeId: string | null;
}

export const NO_FILTERS: ExpenseFilters = { period: 'today', from: '', to: '', categoryId: null, storeId: null };

export const queryOf = ({ period, from, to, categoryId, storeId }: ExpenseFilters, today: string): ExpenseQuery => ({
  ...(period === 'custom' ? { from, to } : periodRange(period, today)),
  categoryId,
  storeId,
});

export function ExpenseFiltersSheet({
  value,
  today,
  onApply,
  onClose,
}: {
  value: ExpenseFilters;
  today: string;
  onApply: (value: ExpenseFilters) => void;
  onClose: () => void;
}) {
  const colors = useColors();
  const categories = useExpenseCategories();
  const stores = useExpenseStores();
  const [period, setPeriod] = useState(value.period);
  const [from, setFrom] = useState(typedDay(queryOf(value, today).from));
  const [to, setTo] = useState(typedDay(queryOf(value, today).to));
  const [categoryId, setCategoryId] = useState(value.categoryId ?? ALL);
  const [storeId, setStoreId] = useState(value.storeId ?? ALL);

  const typed = { from: parseDay(from), to: parseDay(to) };
  const errors = period === 'custom' ? rangeErrors(typed, today) : {};
  const valid = !errors.from && !errors.to;
  const draft: ExpenseFilters = {
    period,
    from: period === 'custom' ? (typed.from ?? '') : '',
    to: period === 'custom' ? (typed.to ?? '') : '',
    categoryId: categoryId === ALL ? null : categoryId,
    storeId: storeId === ALL ? null : storeId,
  };
  const preview = useExpenses(queryOf(draft, today), valid);
  const count = valid && !preview.isPlaceholderData ? preview.data?.pages[0]?.summary.count : undefined;

  const dateField = (label: string, text: string, onChange: (text: string) => void, error: string | undefined) => (
    <View style={styles.date}>
      <Text style={{ color: colors.textMuted }}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        keyboardType="numbers-and-punctuation"
        placeholder="DD/MM/AAAA"
        placeholderTextColor={colors.textMuted}
        value={text}
        onChangeText={onChange}
        style={[styles.input, { borderColor: error ? colors.destructive : colors.border, color: colors.text }]}
      />
      {error && <Text style={{ color: colors.destructive }}>{error}</Text>}
    </View>
  );

  return (
    <Modal transparent animationType="slide" onRequestClose={onClose}>
      <Pressable accessibilityLabel="Cerrar" style={styles.backdrop} onPress={onClose} />
      <SafeAreaView edges={['bottom']} style={[styles.sheet, { backgroundColor: colors.card }]}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
            Filtrar gastos
          </Text>
          <Text style={[styles.label, { color: colors.text }]}>Período</Text>
          <View accessibilityRole="radiogroup" accessibilityLabel="Período" style={styles.choices}>
            {PERIODS.map((option) => (
              <Choice
                key={option.value}
                label={option.label}
                checked={period === option.value}
                onPress={() => setPeriod(option.value)}
              />
            ))}
          </View>
          {period === 'custom' && (
            <View style={styles.dates}>
              {dateField('Desde', from, setFrom, errors.from)}
              {dateField('Hasta', to, setTo, errors.to)}
            </View>
          )}
          <SelectField
            label="Categoría"
            value={categoryId}
            onChange={setCategoryId}
            options={[
              { value: ALL, label: 'Todas las categorías' },
              ...(categories.data ?? []).map((category) => ({
                value: category.id,
                label: category.isActive ? category.name : `${category.name} (desactivada)`,
              })),
            ]}
          />
          <SelectField
            label="Tienda"
            value={storeId}
            onChange={setStoreId}
            options={[
              { value: ALL, label: 'Todas las tiendas' },
              { value: NO_STORE, label: `${WHOLE_BUSINESS} (sin tienda)` },
              ...(stores.data ?? []).map((store) => ({ value: store.id, label: store.name })),
            ]}
          />
          <Text style={{ color: colors.textMuted }}>Incluye «Todo el negocio (sin tienda)».</Text>
        </ScrollView>
        <View style={styles.actions}>
          <Button title="Quitar filtros" variant="outline" onPress={() => onApply(NO_FILTERS)} />
          <View style={styles.grow}>
            <Button
              title={count === undefined ? 'Ver gastos' : `Ver ${expensesCount(count)}`}
              onPress={() => {
                if (valid) onApply(draft);
              }}
            />
          </View>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: {
    maxHeight: '85%',
    padding: 16,
    gap: 12,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
  },
  content: { gap: 12 },
  title: { fontSize: 20, fontWeight: '600' },
  label: { fontSize: 14, fontWeight: '500' },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  dates: { flexDirection: 'row', gap: 12 },
  date: { flex: 1, gap: 4 },
  input: { minHeight: 44, borderWidth: 1, borderRadius: radius.control, paddingHorizontal: 12, fontSize: 16 },
  actions: { flexDirection: 'row', gap: 12 },
  grow: { flex: 1 },
});
