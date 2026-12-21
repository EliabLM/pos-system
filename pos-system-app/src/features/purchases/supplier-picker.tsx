import type { Supplier } from '@pos/dto-types';
import { useState } from 'react';
import { ActivityIndicator, FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useSettled } from '@/features/products/use-products';
import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { NewSupplierSheet } from './new-supplier-sheet';
import { useSuppliers } from './use-purchases';

export function SupplierPicker({ onPick, onClose }: { onPick: (supplier: Supplier) => void; onClose: () => void }) {
  const colors = useColors();
  const [text, setText] = useState('');
  const [creating, setCreating] = useState(false);
  const list = useSuppliers(useSettled(text.trim()));
  const suppliers = list.data?.pages.flatMap((page) => page.data) ?? [];

  if (creating) return <NewSupplierSheet onCreated={onPick} onCancel={() => setCreating(false)} />;

  return (
    <Modal transparent animationType="slide" onRequestClose={onClose}>
      <Pressable accessibilityLabel="Cerrar" style={styles.backdrop} onPress={onClose} />
      <SafeAreaView edges={['bottom']} style={[styles.sheet, { backgroundColor: colors.card }]}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          Proveedor
        </Text>
        <TextInput
          accessibilityLabel="Buscar proveedor"
          autoFocus
          autoCorrect={false}
          maxLength={100}
          placeholder="Buscar proveedor"
          placeholderTextColor={colors.textMuted}
          value={text}
          onChangeText={setText}
          style={[styles.input, { borderColor: colors.primary, color: colors.text }]}
        />
        {list.error && (
          <View style={styles.message}>
            <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
              {failureOf(list.error)}
            </Text>
            <Button title="Reintentar" variant="outline" loading={list.isFetching} onPress={() => void list.refetch()} />
          </View>
        )}
        <FlatList
          data={suppliers}
          keyExtractor={(item) => item.id}
          keyboardShouldPersistTaps="handled"
          onEndReached={() => {
            if (list.hasNextPage && !list.isFetching) void list.fetchNextPage();
          }}
          renderItem={({ item }) => {
            const facts = [item.email, item.taxId].filter(Boolean).join(' · ');
            return (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={['Elegir ' + item.name, facts].filter(Boolean).join(', ')}
                onPress={() => onPick(item)}
                style={[styles.option, { borderTopColor: colors.border }]}>
                <Text style={[styles.name, { color: colors.text }]}>{item.name}</Text>
                {facts !== '' && <Text style={[styles.facts, { color: colors.textMuted }]}>{facts}</Text>}
              </Pressable>
            );
          }}
          ListEmptyComponent={
            list.isPending ? (
              <ActivityIndicator color={colors.primary} />
            ) : list.error ? undefined : (
              <Text style={{ color: colors.textMuted }}>No se encontraron proveedores</Text>
            )
          }
        />
        <Button title="Crear proveedor" variant="outline" onPress={() => setCreating(true)} />
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: {
    maxHeight: '75%',
    padding: 16,
    gap: 12,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
  },
  title: { fontSize: 18, fontWeight: '600' },
  input: { minHeight: 48, borderWidth: 1, borderRadius: radius.control, paddingHorizontal: 12, fontSize: 16 },
  message: { gap: 8 },
  option: { minHeight: 52, justifyContent: 'center', borderTopWidth: 1, paddingVertical: 8 },
  name: { fontSize: 15 },
  facts: { fontSize: 13 },
});
