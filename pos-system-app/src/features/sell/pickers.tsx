import type { Customer } from '@pos/dto-types';
import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';

import { useSettled } from '@/features/products/use-products';
import { failureOf } from '@/features/shift/failure';
import { money } from '@/features/shift/format';
import { useColors } from '@/ui/theme';
import type { addOne } from './cart';
import { styles } from './styles';
import { useCustomerSearch, useProductSearch } from './use-sell';

/**
 * Searches the catalogue; a product out of stock shows «Sin stock» and cannot be
 * added, unless `beyondStock` (the sale may go for approval).
 */
export function ProductPicker({
  onAdd,
  beyondStock = false,
}: {
  onAdd: (product: Parameters<typeof addOne>[1]) => void;
  beyondStock?: boolean;
}) {
  const colors = useColors();
  const [text, setText] = useState('');
  const search = useSettled(text.trim());
  const found = useProductSearch(search);

  return (
    <View style={styles.field}>
      <TextInput
        accessibilityLabel="Buscar producto"
        placeholder="Nombre, SKU o código"
        placeholderTextColor={colors.textMuted}
        autoCorrect={false}
        value={text}
        onChangeText={setText}
        style={[styles.input, { borderColor: colors.border, color: colors.text }]}
      />
      {search.length > 0 && found.isError && <Text style={{ color: colors.destructive }}>{failureOf(found.error)}</Text>}
      {search.length > 0 &&
        found.data?.map((product) => {
          const out = product.currentStock <= 0;
          const blocked = out && !beyondStock;
          return (
            <Pressable
              key={product.id}
              accessibilityRole="button"
              accessibilityLabel={`Agregar ${product.name}`}
              accessibilityState={{ disabled: blocked }}
              disabled={blocked}
              onPress={() => onAdd(product)}
              style={[styles.result, { borderColor: colors.border }, blocked && styles.disabled]}>
              <View style={styles.lineText}>
                <Text style={[styles.name, { color: colors.text }]}>{product.name}</Text>
                <Text style={{ color: colors.textMuted }}>
                  {money.format(product.salePrice)}
                  {out ? '' : ` · ${product.currentStock} disponibles`}
                </Text>
              </View>
              {out ? (
                <Text style={[styles.badge, { backgroundColor: colors.warning, color: colors.warningText }]}>Sin stock</Text>
              ) : (
                <Text style={[styles.add, { color: colors.primary }]}>+</Text>
              )}
            </Pressable>
          );
        })}
      {search.length > 0 && found.data?.length === 0 && (
        <Text style={{ color: colors.textMuted }}>Ningún producto coincide con la búsqueda</Text>
      )}
    </View>
  );
}

/** Searches the customers of the organization. */
export function CustomerPicker({ onSelect }: { onSelect: (customer: { id: string; name: string }) => void }) {
  const colors = useColors();
  const [text, setText] = useState('');
  const search = useSettled(text.trim());
  const found = useCustomerSearch(search);
  const nameOf = (customer: Customer) => `${customer.firstName} ${customer.lastName}`.trim();

  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: colors.text }]}>Cliente (opcional)</Text>
      <TextInput
        accessibilityLabel="Buscar cliente"
        placeholder="Nombre, documento o teléfono"
        placeholderTextColor={colors.textMuted}
        autoCorrect={false}
        value={text}
        onChangeText={setText}
        style={[styles.input, { borderColor: colors.border, color: colors.text }]}
      />
      {search.length > 0 &&
        found.data?.map((customer) => (
          <Pressable
            key={customer.id}
            accessibilityRole="button"
            accessibilityLabel={`Elegir ${nameOf(customer)}`}
            onPress={() => onSelect({ id: customer.id, name: nameOf(customer) })}
            style={[styles.result, { borderColor: colors.border }]}>
            <Text style={{ color: colors.text }}>{nameOf(customer)}</Text>
          </Pressable>
        ))}
    </View>
  );
}
