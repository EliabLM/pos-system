import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { radius, useColors } from '@/ui/theme';
import { useLenderSuggestions } from './use-loans';

export function LenderField({
  value,
  onChange,
  error,
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  error: string | null;
  disabled: boolean;
}) {
  const colors = useColors();
  const [open, setOpen] = useState(false);
  const typed = value.trim();
  const suggestions = useLenderSuggestions(value, open);
  const options = open ? (suggestions.data ?? []) : [];
  const exact = options.some((option) => option.name.toLocaleLowerCase('es') === typed.toLocaleLowerCase('es'));
  const offerNew = open && typed.length > 0 && !exact;

  const pick = (name: string) => {
    onChange(name);
    setOpen(false);
  };

  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: colors.text }]}>
        ¿Quién te prestó? <Text style={{ color: colors.destructive }}>*</Text>
      </Text>
      <View>
        <TextInput
          accessibilityLabel="¿Quién te prestó?"
          autoCorrect={false}
          maxLength={120}
          editable={!disabled}
          value={value}
          onFocus={() => setOpen(true)}
          onChangeText={(next) => {
            onChange(next);
            setOpen(true);
          }}
          style={[
            styles.input,
            { borderColor: error ? colors.destructive : colors.border, backgroundColor: colors.card, color: colors.text },
          ]}
        />
        <View pointerEvents="none" style={styles.icon}>
          <SymbolView name={{ ios: 'magnifyingglass', android: 'search', web: 'search' }} tintColor={colors.text} size={18} />
        </View>
      </View>
      {error && <Text style={[styles.hint, { color: colors.destructive }]}>{error}</Text>}
      {(options.length > 0 || offerNew) && (
        <View style={[styles.list, { backgroundColor: colors.card, borderColor: colors.border }]}>
          {options.length > 0 && <Text style={[styles.hint, styles.pad, { color: colors.textMuted }]}>Ya los usaste</Text>}
          {options.map((option) => (
            <Pressable
              key={option.name}
              accessibilityRole="button"
              accessibilityLabel={`${option.name}, ${option.loans === 1 ? '1 préstamo' : `${option.loans} préstamos`}`}
              onPress={() => pick(option.name)}
              style={[styles.option, styles.pad]}>
              <Text style={[styles.name, { color: colors.text }]}>{option.name}</Text>
              <Text style={[styles.hint, { color: colors.textMuted }]}>
                {option.loans === 1 ? '1 préstamo' : `${option.loans} préstamos`}
              </Text>
            </Pressable>
          ))}
          {offerNew && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Usar «${typed}» como nombre nuevo`}
              onPress={() => pick(typed)}
              style={[styles.option, styles.pad]}>
              <Text style={[styles.name, { color: colors.text }]}>+  Usar «{typed}» como nombre nuevo</Text>
            </Pressable>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: 6 },
  label: { fontSize: 14, fontWeight: '500' },
  input: { minHeight: 48, borderWidth: 1, borderRadius: radius.control, paddingHorizontal: 12, paddingRight: 40, fontSize: 16 },
  icon: { position: 'absolute', right: 12, top: 0, bottom: 0, justifyContent: 'center' },
  hint: { fontSize: 13 },
  list: { borderWidth: 1, borderRadius: radius.card, paddingVertical: 4 },
  pad: { paddingHorizontal: 12, paddingVertical: 8 },
  option: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  name: { fontSize: 15, flexShrink: 1 },
});
