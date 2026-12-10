import { StyleSheet, Text, TextInput, View } from 'react-native';

import { Choice } from '@/features/sell/controls';
import { parseDay } from '@/features/shift/parse-day';
import { useMe } from '@/features/session/app-session';
import { radius, useColors } from '@/ui/theme';
import { useStores, type SaleStatusFilter } from './use-sales';

export interface SaleFiltersValue {
  status: SaleStatusFilter | null;
  /** What is typed in each date field; it filters once it is a whole day. */
  from: string;
  to: string;
  storeId: string | null;
}

export const NO_FILTERS: SaleFiltersValue = { status: null, from: '', to: '', storeId: null };

const STATUSES: { value: SaleStatusFilter | null; label: string }[] = [
  { value: null, label: 'Todas' },
  { value: 'PAID', label: 'Pagadas' },
  { value: 'CREDIT', label: 'A crédito' },
  { value: 'OVERDUE', label: 'Vencidas' },
  { value: 'CANCELLED', label: 'Anuladas' },
];

/** Filters of the list: status, dates and, for an owner with several stores, the store. */
export function SaleFilters({
  value,
  onChange,
}: {
  value: SaleFiltersValue;
  onChange: (value: SaleFiltersValue) => void;
}) {
  const colors = useColors();
  const { data: me } = useMe();
  const stores = useStores(me?.role === 'OWNER');
  const unfinished = [value.from, value.to].some((text) => text !== '' && !parseDay(text));

  const dateField = (field: 'from' | 'to', label: string) => (
    <View style={styles.date}>
      <Text style={{ color: colors.textMuted }}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        keyboardType="numbers-and-punctuation"
        placeholder="DD/MM/AAAA"
        placeholderTextColor={colors.textMuted}
        value={value[field]}
        onChangeText={(text) => onChange({ ...value, [field]: text })}
        style={[styles.input, { borderColor: colors.border, backgroundColor: colors.card, color: colors.text }]}
      />
    </View>
  );

  return (
    <View style={styles.filters}>
      <View accessibilityRole="radiogroup" accessibilityLabel="Estado" style={styles.choices}>
        {STATUSES.map((option) => (
          <Choice
            key={option.label}
            label={option.label}
            checked={value.status === option.value}
            onPress={() => onChange({ ...value, status: option.value })}
          />
        ))}
      </View>
      {stores.data && stores.data.length > 1 && (
        <View accessibilityRole="radiogroup" accessibilityLabel="Tienda" style={styles.choices}>
          {[{ id: null, name: 'Todas las tiendas' }, ...stores.data].map((store) => (
            <Choice
              key={store.id ?? 'all'}
              label={store.name}
              checked={value.storeId === store.id}
              onPress={() => onChange({ ...value, storeId: store.id })}
            />
          ))}
        </View>
      )}
      <View style={styles.dates}>
        {dateField('from', 'Desde')}
        {dateField('to', 'Hasta')}
      </View>
      {unfinished && <Text style={{ color: colors.textMuted }}>Escribe las fechas como DD/MM/AAAA</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  filters: { gap: 8, paddingBottom: 8 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  dates: { flexDirection: 'row', gap: 8 },
  date: { flex: 1, gap: 4 },
  input: { minHeight: 44, borderWidth: 1, borderRadius: radius.control, paddingHorizontal: 12, fontSize: 16 },
});
