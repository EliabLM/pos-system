import type { Product } from '@pos/dto-types';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useProducts, useSettled } from '@/features/products/use-products';
import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';

const stockFacts = (product: Product) =>
  [product.sku, `${product.currentStock} en stock`].filter(Boolean).join(' · ');

interface ProductPickerProps {
  onPick: (product: Product) => void;
  onClose: () => void;
  title?: string;
  facts?: (product: Product) => string;
  added?: ReadonlySet<string>;
  footnote?: string;
  action?: ReactNode;
}

export function ProductPicker({
  onPick,
  onClose,
  title = 'Producto',
  facts: factsOf = stockFacts,
  added,
  footnote = 'Busca por nombre, SKU o código de barras. Los desactivados no salen.',
  action,
}: ProductPickerProps) {
  const colors = useColors();
  const [text, setText] = useState('');
  const search = useSettled(text.trim());
  const list = useProducts({ search, status: 'active' });
  const products = list.data?.pages.flatMap((page) => page.data) ?? [];

  return (
    <Modal transparent animationType="slide" onRequestClose={onClose}>
      <Pressable accessibilityLabel="Cerrar" style={styles.backdrop} onPress={onClose} />
      <SafeAreaView edges={['bottom']} style={[styles.sheet, { backgroundColor: colors.card }]}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          {title}
        </Text>
        <TextInput
          accessibilityLabel="Buscar producto"
          autoFocus
          autoCorrect={false}
          placeholder="Buscar producto..."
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
          data={products}
          keyExtractor={(item) => item.id}
          keyboardShouldPersistTaps="handled"
          onEndReached={() => {
            if (list.hasNextPage && !list.isFetching) void list.fetchNextPage();
          }}
          renderItem={({ item }) => {
            const facts = factsOf(item);
            const already = added?.has(item.id) ?? false;
            return (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Elegir ${item.name}, ${facts}${already ? ', Agregado' : ''}`}
                accessibilityState={{ disabled: already }}
                disabled={already}
                onPress={() => onPick(item)}
                style={[styles.option, { borderTopColor: colors.border }]}>
                <Text style={[styles.initial, { color: colors.textMuted, backgroundColor: colors.page }]}>
                  {item.name.charAt(0).toUpperCase()}
                </Text>
                <View style={styles.grow}>
                  <Text style={[styles.name, { color: colors.text }]}>{item.name}</Text>
                  <Text style={[styles.facts, { color: colors.textMuted }]}>{facts}</Text>
                </View>
                {already && (
                  <Text style={[styles.added, { color: colors.textMuted, backgroundColor: colors.page }]}>Agregado</Text>
                )}
              </Pressable>
            );
          }}
          ListEmptyComponent={
            list.isPending ? (
              <ActivityIndicator color={colors.primary} />
            ) : list.error ? undefined : (
              <Text style={{ color: colors.textMuted }}>Ningún producto coincide con la búsqueda</Text>
            )
          }
        />
        {footnote !== '' && <Text style={[styles.facts, { color: colors.textMuted }]}>{footnote}</Text>}
        {action}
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
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, borderTopWidth: 1, paddingVertical: 10 },
  initial: { width: 40, height: 40, lineHeight: 40, textAlign: 'center', borderRadius: radius.control, overflow: 'hidden', fontWeight: '600' },
  grow: { flex: 1 },
  added: { fontSize: 12, paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.control, overflow: 'hidden' },
  name: { fontSize: 15 },
  facts: { fontSize: 13 },
});
