import type { StockShortage } from '@pos/dto-types';
import { Modal, ScrollView, StyleSheet, Text, View } from 'react-native';

import { missingText } from '@/features/pending-sales/format';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { styles as sell } from './styles';

/** What approving does for one product short of `missing` units. */
const entryText = (missing: number) =>
  `Se creará una entrada automática de ${missing} ${missing === 1 ? 'unidad' : 'unidades'} para poder venderlo`;

/**
 * The owner sells a product short of stock: it says what is missing and the
 * owner approves it on the spot (#328). «Rechazar» goes back to the cart.
 */
export function StockApprovalModal({
  shortages,
  onApprove,
  onReject,
}: {
  shortages: StockShortage[];
  onApprove: () => void;
  onReject: () => void;
}) {
  const colors = useColors();
  return (
    <Modal visible animationType="slide" transparent onRequestClose={onReject}>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text accessibilityRole="header" style={[sell.title, { color: colors.text }]}>
            Falta stock para esta venta
          </Text>
          <Text style={{ color: colors.textMuted }}>
            Si la apruebas, la venta se registra y queda marcada como «Aprobada sin stock».
          </Text>
          <ScrollView contentContainerStyle={sell.list}>
            {shortages.map(({ productId, productName, requested, available }) => {
              const missing = missingText(requested, available);
              return (
                <View key={productId}>
                  <View accessible accessibilityLabel={`${productName}: ${missing.toLowerCase()}`}>
                    <Text style={[sell.name, { color: colors.text }]}>{productName}</Text>
                    <Text style={{ color: colors.destructive }}>{missing}</Text>
                  </View>
                  <Text style={{ color: colors.textMuted }}>{entryText(requested - available)}</Text>
                </View>
              );
            })}
          </ScrollView>
          <Button title="Aprobar" onPress={onApprove} />
          <Button title="Rechazar" variant="outline" onPress={onReject} />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: {
    maxHeight: '75%',
    gap: 12,
    padding: 16,
    borderWidth: 1,
    borderTopLeftRadius: radius.card,
    borderTopRightRadius: radius.card,
  },
});
