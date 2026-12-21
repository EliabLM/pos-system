import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PERIODS, periodRange, rangeErrors, typedDay, type Period } from '@/features/expenses/format';
import { useSettled } from '@/features/products/use-products';
import { Choice } from '@/features/sell/controls';
import { failureOf } from '@/features/shift/failure';
import { parseDay } from '@/features/shift/parse-day';
import { Button } from '@/ui/button';
import { SelectField } from '@/ui/select';
import { radius, useColors } from '@/ui/theme';
import { movementsCount, TYPES, type MovementType } from './format';
import { useMovementProducts, useMovements, useMovementUsers, type MovementQuery } from './use-movements';

const ALL = 'all';

interface Named {
  id: string;
  name: string;
}

export interface MovementFilters {
  period: Period;
  from: string;
  to: string;
  type: MovementType | null;
  product: Named | null;
  user: Named | null;
  search: string;
}

export const NO_FILTERS: MovementFilters = {
  period: 'week',
  from: '',
  to: '',
  type: null,
  product: null,
  user: null,
  search: '',
};

export const queryOf = (
  { period, from, to, type, product, user, search }: MovementFilters,
  today: string,
): MovementQuery => ({
  ...(period === 'custom' ? { from, to } : periodRange(period, today)),
  type,
  productId: product?.id ?? null,
  userId: user?.id ?? null,
  search,
});

export function MovementFiltersSheet({
  value,
  today,
  onApply,
  onClose,
}: {
  value: MovementFilters;
  today: string;
  onApply: (value: MovementFilters) => void;
  onClose: () => void;
}) {
  const colors = useColors();
  const users = useMovementUsers();
  const [period, setPeriod] = useState(value.period);
  const [from, setFrom] = useState(typedDay(queryOf(value, today).from));
  const [to, setTo] = useState(typedDay(queryOf(value, today).to));
  const [type, setType] = useState(value.type);
  const [product, setProduct] = useState(value.product);
  const [user, setUser] = useState(value.user);
  const [search, setSearch] = useState(value.search);

  const typed = { from: parseDay(from), to: parseDay(to) };
  const errors = period === 'custom' ? rangeErrors(typed, today) : {};
  const valid = !errors.from && !errors.to;
  const draft: MovementFilters = {
    period,
    from: period === 'custom' ? (typed.from ?? '') : '',
    to: period === 'custom' ? (typed.to ?? '') : '',
    type,
    product,
    user,
    search: search.trim(),
  };
  const settled = useSettled(draft.search);
  const preview = useMovements({ ...queryOf(draft, today), search: settled }, valid);
  const current = valid && settled === draft.search && !preview.isPlaceholderData;
  const count = current ? preview.data?.pages[0]?.summary.count : undefined;

  const field = (
    label: string,
    text: string,
    onChange: (text: string) => void,
    placeholder: string,
    error?: string,
  ) => (
    <View style={styles.field}>
      <Text style={[styles.label, { color: colors.text }]}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        keyboardType={placeholder === 'DD/MM/AAAA' ? 'numbers-and-punctuation' : 'default'}
        maxLength={100}
        autoCorrect={false}
        placeholder={placeholder}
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
            Filtrar movimientos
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
              <View style={styles.grow}>{field('Desde', from, setFrom, 'DD/MM/AAAA', errors.from)}</View>
              <View style={styles.grow}>{field('Hasta', to, setTo, 'DD/MM/AAAA', errors.to)}</View>
            </View>
          )}
          <Text style={[styles.label, { color: colors.text }]}>Tipo</Text>
          <View accessibilityRole="radiogroup" accessibilityLabel="Tipo" style={styles.choices}>
            <Choice label="Todos" checked={type === null} onPress={() => setType(null)} />
            {TYPES.map((option) => (
              <Choice
                key={option.value}
                label={option.label}
                checked={type === option.value}
                onPress={() => setType(option.value)}
              />
            ))}
          </View>
          <ProductField value={product} onChange={setProduct} />
          <SelectField
            label="Usuario"
            value={user?.id ?? ALL}
            onChange={(id) => setUser(users.data?.find((member) => member.id === id) ?? null)}
            options={[
              { value: ALL, label: 'Todos los usuarios' },
              ...(users.data ?? []).map((member) => ({ value: member.id, label: member.name })),
            ]}
          />
          {users.error && !users.data && (
            <>
              <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
                {failureOf(users.error)}
              </Text>
              <Button title="Reintentar" variant="outline" onPress={() => void users.refetch()} />
            </>
          )}
          {field('Razón o referencia', search, setSearch, 'Texto a buscar')}
        </ScrollView>
        <View style={styles.actions}>
          <Button title="Quitar filtros" variant="outline" onPress={() => onApply(NO_FILTERS)} />
          <View style={styles.grow}>
            <Button
              title={count === undefined ? 'Ver movimientos' : `Ver ${movementsCount(count)}`}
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

function ProductField({ value, onChange }: { value: Named | null; onChange: (value: Named | null) => void }) {
  const colors = useColors();
  const [text, setText] = useState('');
  const search = useSettled(text.trim());
  const found = useMovementProducts(search);

  if (value) {
    return (
      <View style={styles.field}>
        <Text style={[styles.label, { color: colors.text }]}>Producto</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Quitar producto ${value.name}`}
          onPress={() => {
            setText('');
            onChange(null);
          }}
          style={[styles.option, { borderColor: colors.primary }]}>
          <Text style={[styles.optionText, { color: colors.text }]}>{value.name}</Text>
          <Text style={{ color: colors.textMuted }}>×</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: colors.text }]}>Producto</Text>
      <TextInput
        accessibilityLabel="Producto"
        autoCorrect={false}
        placeholder="Buscar producto…"
        placeholderTextColor={colors.textMuted}
        value={text}
        onChangeText={setText}
        style={[styles.input, { borderColor: colors.border, color: colors.text }]}
      />
      {search.length > 0 && found.isError && <Text style={{ color: colors.destructive }}>{failureOf(found.error)}</Text>}
      {search.length > 0 &&
        found.data?.map((product) => (
          <Pressable
            key={product.id}
            accessibilityRole="button"
            accessibilityLabel={`Elegir ${product.name}`}
            onPress={() => onChange({ id: product.id, name: product.name })}
            style={[styles.option, { borderColor: colors.border }]}>
            <Text style={[styles.optionText, { color: colors.text }]}>{product.name}</Text>
          </Pressable>
        ))}
      {search.length > 0 && found.data?.length === 0 && (
        <Text style={{ color: colors.textMuted }}>Ningún producto coincide con la búsqueda</Text>
      )}
    </View>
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
  field: { gap: 6 },
  input: { minHeight: 44, borderWidth: 1, borderRadius: radius.control, paddingHorizontal: 12, fontSize: 16 },
  option: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: radius.control,
    paddingHorizontal: 12,
  },
  optionText: { flex: 1, fontSize: 16 },
  actions: { flexDirection: 'row', gap: 12 },
  grow: { flex: 1 },
});
