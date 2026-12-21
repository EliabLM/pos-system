import type { Supplier } from '@pos/dto-types';
import { KeyboardAvoidingView, Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { announce } from '@/features/expenses/notice';
import { SupplierFields, useSupplierDraft } from '@/features/suppliers/supplier-fields';
import { checkShortSupplier } from '@/features/suppliers/supplier-form';
import { useCreateSupplier } from '@/features/suppliers/use-suppliers';
import { Button } from '@/ui/button';
import { useColors } from '@/ui/theme';

interface NewSupplierSheetProps {
  onCreated: (supplier: Supplier) => void;
  onCancel: () => void;
}

export function NewSupplierSheet({ onCreated, onCancel }: NewSupplierSheetProps) {
  const colors = useColors();
  const create = useCreateSupplier();
  const form = useSupplierDraft(undefined, create.reset, checkShortSupplier);

  function save() {
    const body = form.check();
    if (!body) return;
    create.mutate(body, {
      onSuccess: (supplier) => {
        announce('Proveedor creado correctamente');
        onCreated(supplier);
      },
    });
  }

  return (
    <Modal
      transparent
      animationType="slide"
      onRequestClose={() => {
        if (!create.isPending) onCancel();
      }}>
      <KeyboardAvoidingView behavior="padding" style={styles.backdrop}>
        <SafeAreaView edges={['bottom']} style={[styles.sheet, { backgroundColor: colors.page }]}>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
            Crear proveedor
          </Text>
          <ScrollView contentContainerStyle={styles.fields} keyboardShouldPersistTaps="handled">
            <SupplierFields form={form} error={create.error} disabled={create.isPending} withState={false} />
          </ScrollView>
          <View style={styles.actions}>
            <View style={styles.action}>
              <Button title="Cancelar" variant="outline" disabled={create.isPending} onPress={onCancel} />
            </View>
            <View style={styles.action}>
              <Button title="Crear proveedor" loading={create.isPending} onPress={save} />
            </View>
          </View>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.4)' },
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
  title: { fontSize: 18, fontWeight: '600' },
  fields: { gap: 14 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  action: { flexGrow: 1 },
});
