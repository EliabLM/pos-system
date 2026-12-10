import type { ShiftOption } from '@pos/dto-types';
import { useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { parseDay } from './parse-day';
import { useShiftOptions } from './use-shift';

/** A caja picked as a filter. */
export interface RegisterChoice {
  id: string;
  label: string;
}

export interface HistoryFiltersValue {
  /** What is typed in the day field; it filters once it is a whole day. */
  day: string;
  register: RegisterChoice | null;
}

export const NO_FILTERS: HistoryFiltersValue = { day: '', register: null };

const ALL = 'Todas las cajas';
const labelOf = (option: ShiftOption) => `${option.name} · ${option.store.name}`;

/** Filters of the historial: the day the shift was opened and the caja. */
export function HistoryFilters({
  value,
  onChange,
}: {
  value: HistoryFiltersValue;
  onChange: (value: HistoryFiltersValue) => void;
}) {
  const colors = useColors();
  const [picking, setPicking] = useState(false);
  const register = value.register?.label ?? ALL;

  return (
    <View style={styles.filters}>
      <TextInput
        accessibilityLabel="Filtrar por día"
        keyboardType="numbers-and-punctuation"
        placeholder="Día (DD/MM/AAAA)"
        placeholderTextColor={colors.textMuted}
        value={value.day}
        onChangeText={(day) => onChange({ ...value, day })}
        style={[styles.field, styles.input, { borderColor: colors.border, backgroundColor: colors.card, color: colors.text }]}
      />
      {value.day !== '' && !parseDay(value.day) && (
        <Text style={{ color: colors.textMuted }}>Escribe el día como DD/MM/AAAA</Text>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Caja: ${register}`}
        onPress={() => setPicking(true)}
        style={[styles.field, styles.select, { borderColor: colors.border, backgroundColor: colors.card }]}>
        <Text numberOfLines={1} style={[styles.selected, { color: colors.text }]}>
          {register}
        </Text>
        <Text style={{ color: colors.textMuted }}>▾</Text>
      </Pressable>
      {(value.day !== '' || value.register) && (
        <Button title="Quitar filtros" variant="outline" onPress={() => onChange(NO_FILTERS)} />
      )}
      {picking && (
        <RegisterPicker
          selected={value.register}
          onClose={() => setPicking(false)}
          onSelect={(choice) => {
            onChange({ ...value, register: choice });
            setPicking(false);
          }}
        />
      )}
    </View>
  );
}

/** A sheet with the cajas where the person can work, and a way to remove the filter. */
function RegisterPicker({
  selected,
  onSelect,
  onClose,
}: {
  selected: RegisterChoice | null;
  onSelect: (choice: RegisterChoice | null) => void;
  onClose: () => void;
}) {
  const colors = useColors();
  const options = useShiftOptions();

  return (
    <Modal visible animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View accessibilityLabel="Elegir caja" style={[styles.sheet, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
            Elegir caja
          </Text>
          <FlatList
            data={options.data ?? []}
            keyExtractor={(item) => item.id}
            ListHeaderComponent={<Choice label={ALL} selected={selected === null} onPress={() => onSelect(null)} />}
            renderItem={({ item }) => (
              <Choice
                label={labelOf(item)}
                selected={selected?.id === item.id}
                onPress={() => onSelect({ id: item.id, label: labelOf(item) })}
              />
            )}
          />
          <Button title="Cerrar" variant="outline" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

function Choice({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.choice, { borderColor: colors.border }]}>
      <Text style={[styles.selected, { color: colors.text, fontWeight: selected ? '600' : '400' }]}>{label}</Text>
      {selected && <Text style={{ color: colors.primary }}>✓</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  filters: { gap: 8 },
  field: { minHeight: 44, borderWidth: 1, borderRadius: radius.control, paddingHorizontal: 12 },
  input: { fontSize: 16 },
  select: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  selected: { flex: 1, fontSize: 15 },
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: {
    maxHeight: '75%',
    gap: 12,
    padding: 16,
    borderWidth: 1,
    borderTopLeftRadius: radius.card,
    borderTopRightRadius: radius.card,
  },
  title: { fontSize: 17, fontWeight: '600' },
  choice: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48, borderBottomWidth: 1 },
});
