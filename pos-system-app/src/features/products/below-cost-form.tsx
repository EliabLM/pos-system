import { StyleSheet, Text, View } from 'react-native';

import { radius, useColors } from '@/ui/theme';
import { price } from './format';

const cents = (amount: number) => Math.round(amount * 100);

export function lossWhenTyped(cost: number | null, sale: number | null): number | null {
  if (cost === null || sale === null) return null;
  const loss = cents(cost) - cents(sale);
  return cents(cost) > 0 && loss > 0 ? loss / 100 : null;
}

export function BelowCostFormWarning({ loss }: { loss: number }) {
  const colors = useColors();
  return (
    <View
      accessibilityRole="alert"
      style={[styles.box, { borderColor: colors.destructive, backgroundColor: colors.card }]}>
      <Text accessibilityElementsHidden style={[styles.text, { color: colors.down }]}>
        ↘
      </Text>
      <Text style={[styles.text, styles.grow, { color: colors.down }]}>
        <Text style={styles.bold}>Precio bajo el costo. </Text>
        {`El precio de venta es menor que el costo. Esto resultará en pérdidas: ${price.format(loss)} por unidad. Puedes guardarlo así si lo haces a propósito (liquidar, promoción).`}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flexDirection: 'row', gap: 8, borderWidth: 1, borderRadius: radius.control, padding: 12 },
  text: { fontSize: 14 },
  grow: { flex: 1 },
  bold: { fontWeight: '700' },
});
