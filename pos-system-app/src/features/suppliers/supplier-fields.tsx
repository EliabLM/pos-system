import type { Supplier } from '@pos/dto-types';
import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { ActiveSwitch, Failure } from '@/features/settings/form-parts';
import { radius, useColors } from '@/ui/theme';
import {
  checkSupplier,
  SUPPLIER_FIELDS,
  supplierBody,
  supplierValues,
  type SupplierValues,
} from './supplier-form';

export function useSupplierDraft(saved: Supplier | undefined, onEdit: () => void, checked = checkSupplier) {
  const [typed, setTyped] = useState<{ values: SupplierValues; isActive: boolean } | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const draft = typed ?? { values: supplierValues(saved), isActive: saved?.isActive ?? true };
  const errors = submitted ? checked(draft.values) : {};

  return {
    ...draft,
    errors,
    change(changes: Partial<typeof draft>) {
      onEdit();
      setTyped({ ...draft, ...changes });
    },
    check() {
      setSubmitted(true);
      return Object.keys(checked(draft.values)).length > 0 ? null : supplierBody(draft.values, draft.isActive);
    },
  };
}

interface SupplierFieldsProps {
  form: ReturnType<typeof useSupplierDraft>;
  error: Error | null;
  disabled: boolean;
  withState?: boolean;
}

export function SupplierFields({ form, error, disabled, withState = true }: SupplierFieldsProps) {
  const colors = useColors();

  return (
    <>
      {Object.keys(form.errors).length > 0 && (
        <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
          Revisa los campos marcados.
        </Text>
      )}
      {error && (
        <View style={[styles.failure, { borderColor: colors.destructive, backgroundColor: colors.card }]}>
          <Failure error={error} />
        </View>
      )}
      {SUPPLIER_FIELDS.map((field) => {
        const problem = form.errors[field.name];
        const keyboard = 'keyboard' in field ? field.keyboard : undefined;
        return (
          <View key={field.name} style={styles.field}>
            <Text style={[styles.label, { color: colors.text }]}>
              {field.label}
              {'required' in field && <Text style={{ color: colors.destructive }}> *</Text>}
            </Text>
            <TextInput
              accessibilityLabel={field.label}
              placeholder={field.placeholder}
              placeholderTextColor={colors.textMuted}
              maxLength={255}
              keyboardType={keyboard}
              autoCapitalize={keyboard === 'email-address' ? 'none' : undefined}
              autoCorrect={keyboard === 'email-address' ? false : undefined}
              editable={!disabled}
              value={form.values[field.name]}
              onChangeText={(next) => form.change({ values: { ...form.values, [field.name]: next } })}
              style={[
                styles.input,
                {
                  borderColor: problem ? colors.destructive : colors.border,
                  backgroundColor: colors.card,
                  color: colors.text,
                },
              ]}
            />
            {problem && (
              <Text accessibilityRole="alert" style={[styles.small, { color: colors.destructive }]}>
                {problem}
              </Text>
            )}
          </View>
        );
      })}
      {withState && (
        <ActiveSwitch
          hint="Aparece al crear compras"
          value={form.isActive}
          disabled={disabled}
          onChange={(isActive) => form.change({ isActive })}
        />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  failure: { borderWidth: 1, borderRadius: radius.card, padding: 14 },
  field: { gap: 6 },
  label: { fontSize: 14, fontWeight: '500' },
  input: { minHeight: 48, borderWidth: 1, borderRadius: radius.control, paddingHorizontal: 12, fontSize: 16 },
  small: { fontSize: 13 },
});
