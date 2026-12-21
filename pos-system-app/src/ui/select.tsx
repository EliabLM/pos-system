import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { radius, useColors } from './theme';

export interface SelectOption {
  value: string;
  label: string;
}

export function SelectField({
  label,
  placeholder = '',
  options,
  value,
  footnote,
  disabled = false,
  invalid = false,
  required = false,
  onChange,
}: {
  label: string;
  placeholder?: string;
  options: SelectOption[];
  value: string;
  footnote?: string;
  disabled?: boolean;
  invalid?: boolean;
  required?: boolean;
  onChange: (value: string) => void;
}) {
  const colors = useColors();
  const [open, setOpen] = useState(false);
  const selected = options.find((option) => option.value === value);
  const shown = selected?.label ?? placeholder;

  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: colors.text }]}>
        {label}
        {required && <Text style={{ color: colors.destructive }}> *</Text>}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${shown}`}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={() => setOpen(true)}
        style={[
          styles.box,
          { borderColor: invalid ? colors.destructive : colors.border, backgroundColor: colors.card },
        ]}>
        <Text style={[styles.value, { color: selected ? colors.text : colors.textMuted }]}>{shown}</Text>
        <Text style={{ color: colors.textMuted }}>⌄</Text>
      </Pressable>
      {open && (
        <Modal transparent animationType="slide" onRequestClose={() => setOpen(false)}>
          <Pressable accessibilityLabel="Cerrar" style={styles.backdrop} onPress={() => setOpen(false)} />
          <SafeAreaView edges={['bottom']} style={[styles.sheet, { backgroundColor: colors.card }]}>
            <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
              {label}
            </Text>
            <ScrollView>
              <View accessibilityRole="radiogroup" accessibilityLabel={label}>
                {options.map((option) => (
                  <Pressable
                    key={option.value}
                    accessibilityRole="radio"
                    accessibilityLabel={option.label}
                    accessibilityState={{ checked: option.value === value }}
                    onPress={() => {
                      onChange(option.value);
                      setOpen(false);
                    }}
                    style={[styles.option, { borderTopColor: colors.border }]}>
                    <Text style={[styles.value, { color: colors.text }]}>{option.label}</Text>
                    {option.value === value && <Text style={{ color: colors.primary }}>✓</Text>}
                  </Pressable>
                ))}
              </View>
              {footnote && <Text style={[styles.footnote, { color: colors.textMuted }]}>{footnote}</Text>}
            </ScrollView>
          </SafeAreaView>
        </Modal>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: 6 },
  label: { fontSize: 14, fontWeight: '500' },
  box: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: radius.control,
    paddingHorizontal: 12,
  },
  value: { flex: 1, fontSize: 16 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: {
    maxHeight: '70%',
    padding: 20,
    gap: 8,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
  },
  title: { fontSize: 18, fontWeight: '600' },
  option: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12, borderTopWidth: 1 },
  footnote: { fontSize: 13, paddingTop: 12 },
});
