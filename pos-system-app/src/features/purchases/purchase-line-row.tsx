import { SymbolView } from 'expo-symbols';
import { Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';

import { expenseMoney } from '@/features/expenses/format';
import { radius, useColors } from '@/ui/theme';
import { lineErrors, MAX_QUANTITY, quantityOf, subtotalOf, type PurchaseLine } from './purchase-form';

const NARROW_WIDTH = 360;

interface PurchaseLineRowProps {
  line: PurchaseLine;
  locked: boolean;
  checked: boolean;
  onChange: (line: PurchaseLine) => void;
  onRemove: () => void;
}

export function PurchaseLineRow({ line, locked, checked, onChange, onRemove }: PurchaseLineRowProps) {
  const colors = useColors();
  const narrow = useWindowDimensions().width < NARROW_WIDTH;
  const errors = checked ? lineErrors(line) : { quantity: null, unitCost: null };
  const quantity = quantityOf(line.quantity);
  const subtotal = expenseMoney.format(subtotalOf(line));
  const step = (by: number) => onChange({ ...line, quantity: String(Math.min(MAX_QUANTITY, Math.max(1, quantity + by))) });
  const border = (error: string | null) => ({ borderColor: error ? colors.destructive : colors.border });
  const caption = (text: string) => <Text style={[styles.caption, { color: colors.textMuted }]}>{text}</Text>;

  return (
    <View style={[styles.line, { borderTopColor: colors.border }]}>
      <View style={styles.head}>
        <Text style={[styles.name, { color: colors.text }]}>{line.name}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Quitar ${line.name}`}
          disabled={locked}
          onPress={onRemove}
          style={styles.remove}>
          <SymbolView name={{ ios: 'xmark', android: 'close', web: 'close' }} tintColor={colors.textMuted} size={16} />
        </Pressable>
      </View>
      <View style={styles.fields}>
        <View>
          {caption('Cantidad')}
          <View style={[styles.stepper, border(errors.quantity)]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Restar uno a ${line.name}`}
              disabled={locked || quantity <= 1}
              onPress={() => step(-1)}
              style={[styles.step, { backgroundColor: colors.track }]}>
              <Text style={[styles.sign, { color: colors.text }]}>−</Text>
            </Pressable>
            <TextInput
              accessibilityLabel={`Cantidad de ${line.name}`}
              keyboardType="number-pad"
              maxLength={7}
              editable={!locked}
              value={line.quantity}
              onChangeText={(value) => onChange({ ...line, quantity: value })}
              style={[styles.quantity, { color: colors.text }]}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Sumar uno a ${line.name}`}
              disabled={locked || quantity >= MAX_QUANTITY}
              onPress={() => step(1)}
              style={[styles.step, { backgroundColor: colors.track }]}>
              <Text style={[styles.sign, { color: colors.text }]}>+</Text>
            </Pressable>
          </View>
        </View>
        <View style={styles.price}>
          {caption('Precio unit.')}
          <TextInput
            accessibilityLabel={`Precio unitario de ${line.name}`}
            keyboardType="decimal-pad"
            placeholder="$ 0"
            placeholderTextColor={colors.textMuted}
            editable={!locked}
            value={line.unitCost}
            onChangeText={(value) => onChange({ ...line, unitCost: value })}
            style={[styles.input, border(errors.unitCost), { color: colors.text }]}
          />
        </View>
        <View style={narrow ? styles.subtotalRow : styles.subtotal}>
          {caption('Subtotal')}
          <Text accessibilityLabel={`Subtotal de ${line.name}: ${subtotal}`} style={[styles.amount, { color: colors.text }]}>
            {subtotal}
          </Text>
        </View>
      </View>
      {[errors.quantity, errors.unitCost].map(
        (error) =>
          error && (
            <Text key={error} style={[styles.caption, { color: colors.destructive }]}>
              {error}
            </Text>
          ),
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  subtotalRow: { width: '100%', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  line: { borderTopWidth: 1, paddingTop: 8, gap: 6 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  name: { flex: 1, fontSize: 15 },
  remove: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  fields: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', gap: 8 },
  caption: { fontSize: 12, paddingBottom: 4 },
  stepper: { flexDirection: 'row', height: 42, borderWidth: 1, borderRadius: radius.control, overflow: 'hidden' },
  step: { width: 36, alignItems: 'center', justifyContent: 'center' },
  sign: { fontSize: 20 },
  quantity: { width: 48, textAlign: 'center', fontSize: 15, fontWeight: '600', padding: 0 },
  price: { flex: 1, minWidth: 84 },
  input: { height: 42, borderWidth: 1, borderRadius: radius.control, paddingHorizontal: 8, fontSize: 15, width: '100%' },
  subtotal: { marginLeft: 'auto', alignItems: 'flex-end' },
  amount: { fontSize: 14, fontWeight: '600', lineHeight: 36 },
});
