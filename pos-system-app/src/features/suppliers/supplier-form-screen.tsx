import type { Supplier } from '@pos/dto-types';
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { OwnerOnly } from '@/features/audit/owner-only';
import { announce } from '@/features/expenses/notice';
import { ActiveSwitch, Failure, Form } from '@/features/settings/form-parts';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { DeleteSupplier } from './supplier-actions';
import {
  checkSupplier,
  SUPPLIER_FIELDS,
  supplierBody,
  supplierValues,
  type SupplierValues,
} from './supplier-form';
import { SupplierRoute } from './supplier-route';
import { useCreateSupplier, useUpdateSupplier } from './use-suppliers';

export function NewSupplierScreen() {
  return (
    <OwnerOnly>
      <NewSupplier />
    </OwnerOnly>
  );
}

export function EditSupplierScreen() {
  return <SupplierRoute>{(supplier, failure) => <EditSupplier supplier={supplier} failure={failure} />}</SupplierRoute>;
}

const backToList = () => router.dismissTo('/settings/suppliers');

function NewSupplier() {
  const create = useCreateSupplier();
  const form = useSupplierDraft(undefined, create.reset);

  function save() {
    const body = form.check();
    if (!body) return;
    create.mutate(body, {
      onSuccess: () => {
        announce('Proveedor creado exitosamente');
        backToList();
      },
    });
  }

  return (
    <Form title="Nuevo proveedor" footer={<Button title="Crear proveedor" loading={create.isPending} onPress={save} />}>
      <Fields form={form} error={create.error} disabled={create.isPending} />
    </Form>
  );
}

function EditSupplier({ supplier, failure }: { supplier: Supplier; failure: ReactNode }) {
  const update = useUpdateSupplier(supplier.id);
  const form = useSupplierDraft(supplier, update.reset);

  function save() {
    const body = form.check();
    if (!body) return;
    update.mutate(body, {
      onSuccess: () => {
        announce('Proveedor actualizado exitosamente');
        router.back();
      },
    });
  }

  return (
    <Form
      title="Editar proveedor"
      footer={<Button title="Guardar cambios" loading={update.isPending} onPress={save} />}>
      {failure}
      <Fields form={form} error={update.error} disabled={update.isPending} />
      <DeleteSupplier
        supplier={supplier}
        disabled={update.isPending}
        onDeleted={backToList}
        onDeactivated={() => router.back()}
      />
    </Form>
  );
}

function useSupplierDraft(saved: Supplier | undefined, onEdit: () => void) {
  const [typed, setTyped] = useState<{ values: SupplierValues; isActive: boolean } | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const draft = typed ?? { values: supplierValues(saved), isActive: saved?.isActive ?? true };
  const errors = submitted ? checkSupplier(draft.values) : {};

  return {
    ...draft,
    errors,
    change(changes: Partial<typeof draft>) {
      onEdit();
      setTyped({ ...draft, ...changes });
    },
    check() {
      setSubmitted(true);
      return Object.keys(checkSupplier(draft.values)).length > 0 ? null : supplierBody(draft.values, draft.isActive);
    },
  };
}

interface FieldsProps {
  form: ReturnType<typeof useSupplierDraft>;
  error: Error | null;
  disabled: boolean;
}

function Fields({ form, error, disabled }: FieldsProps) {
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
      <ActiveSwitch
        hint="Aparece al crear compras"
        value={form.isActive}
        disabled={disabled}
        onChange={(isActive) => form.change({ isActive })}
      />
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
