import { StyleSheet, Text, View } from 'react-native';

import { radius, useColors } from '@/ui/theme';
import { price } from './format';

export const lossOf = (product: { lossPerUnit?: number | null | undefined }) =>
  typeof product.lossPerUnit === 'number' ? product.lossPerUnit : null;

export function BelowCostMark() {
  const colors = useColors();
  return (
    <View style={[styles.mark, { backgroundColor: colors.destructiveSoft }]}>
      <Text accessibilityElementsHidden style={[styles.markText, { color: colors.down }]}>
        ↘
      </Text>
      <Text style={[styles.markText, { color: colors.down }]}>Bajo el costo</Text>
    </View>
  );
}

export function BelowCostNotice({ loss, salePrice, costPrice }: { loss: number; salePrice: number; costPrice: number }) {
  const colors = useColors();
  return (
    <View
      accessibilityRole="alert"
      style={[styles.notice, { backgroundColor: colors.destructiveWash, borderColor: colors.destructive }]}>
      <Text style={[styles.noticeTitle, { color: colors.down }]}>{`Cada venta da pérdida de ${price.format(loss)}`}</Text>
      <Text style={[styles.noticeText, { color: colors.text }]}>
        {`El precio de venta (${price.format(salePrice)}) es menor que el costo promedio (${price.format(costPrice)}). El aviso se quita solo al subir el precio o bajar el costo.`}
      </Text>
    </View>
  );
}

export function BelowCostWarning({ loss }: { loss: number }) {
  const colors = useColors();
  return (
    <View accessibilityRole="alert" style={[styles.warning, { borderColor: colors.destructive }]}>
      <Text accessibilityElementsHidden style={[styles.noticeText, { color: colors.down }]}>
        ↘
      </Text>
      <Text style={[styles.noticeText, styles.warningText, { color: colors.down }]}>
        <Text style={styles.bold}>Precio bajo el costo. </Text>
        {`Cada venta da pérdida de ${price.format(loss)}. Puedes guardarlo así, por ejemplo para liquidar.`}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  mark: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 1 },
  markText: { fontSize: 12, fontWeight: '600' },
  notice: { borderWidth: 1, borderRadius: radius.card, padding: 12, gap: 4 },
  noticeTitle: { fontSize: 15, fontWeight: '700' },
  noticeText: { fontSize: 14 },
  warning: { flexDirection: 'row', gap: 8, borderWidth: 1, borderRadius: radius.control, padding: 10 },
  warningText: { flex: 1 },
  bold: { fontWeight: '700' },
});
