import { SymbolView } from 'expo-symbols';
import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { radius, useColors } from '@/ui/theme';

export function FormSheet({ title, locked = false, onClose, children }: { title: string; locked?: boolean; onClose: () => void; children: ReactNode }) {
  const colors = useColors();
  return (
    <Modal transparent animationType="slide" onRequestClose={() => {
        if (!locked) onClose();
      }}>
      <Pressable accessible={false} style={styles.backdrop} onPress={() => {
          if (!locked) onClose();
        }}
      />
      <KeyboardAvoidingView behavior="padding" pointerEvents="box-none">
        <SafeAreaView edges={['bottom']} style={[styles.sheet, { backgroundColor: colors.card }]}>
          <View style={styles.heading}>
            <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
              {title}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Cerrar"
              disabled={locked}
              hitSlop={8}
              onPress={onClose}
              style={styles.close}>
              <SymbolView name={{ ios: 'xmark', android: 'close', web: 'close' }} tintColor={colors.textMuted} size={18} />
            </Pressable>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
            {children}
          </ScrollView>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function TextField({
  label,
  required = false,
  error,
  hint,
  multiline = false,
  ...input
}: {
  label: string;
  required?: boolean;
  error: string | null;
  hint?: string;
  multiline?: boolean;
  value: string;
  onChangeText: (text: string) => void;
  editable: boolean;
  keyboardType?: 'default' | 'decimal-pad' | 'numbers-and-punctuation';
  placeholder?: string;
  maxLength?: number;
}) {
  const colors = useColors();
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: colors.text }]}>
        {label}
        {required && <Text style={{ color: colors.destructive }}> *</Text>}
      </Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.textMuted}
        multiline={multiline}
        {...input}
        style={[
          styles.input,
          { borderColor: error ? colors.destructive : colors.border, backgroundColor: colors.card, color: colors.text },
        ]}
      />
      {error ? (
        <Text accessibilityRole="alert" style={[styles.hint, { color: colors.destructive }]}>
          {error}
        </Text>
      ) : (
        hint && <Text style={[styles.hint, { color: colors.textMuted }]}>{hint}</Text>
      )}
    </View>
  );
}

export function Aside({ children }: { children: ReactNode }) {
  const colors = useColors();
  return (
    <View style={[styles.aside, { backgroundColor: colors.track }]}>
      <Text style={[styles.asideText, { color: colors.text }]}>{children}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: {
    maxHeight: '90%',
    padding: 16,
    gap: 12,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
  },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 20, fontWeight: '600' },
  close: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  body: { gap: 14, paddingBottom: 8 },
  field: { gap: 6 },
  label: { fontSize: 14, fontWeight: '500' },
  input: { minHeight: 48, borderWidth: 1, borderRadius: radius.control, paddingHorizontal: 12, fontSize: 16 },
  hint: { fontSize: 13 },
  aside: { borderRadius: radius.control, padding: 12 },
  asideText: { fontSize: 13 },
});
