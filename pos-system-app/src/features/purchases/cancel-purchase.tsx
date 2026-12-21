import type { Purchase } from '@pos/dto-types';

import { StyleSheet, Text } from 'react-native';

import { Sheet } from '@/features/products/sheet';
import { money } from '@/features/shift/format';
import { Button } from '@/ui/button';
import { useColors } from '@/ui/theme';

interface CancelPurchaseSheetProps {
  purchase: Purchase;
  loading: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

export function CancelPurchaseSheet({ purchase, loading, onConfirm, onClose }: CancelPurchaseSheetProps) {
  const colors = useColors();
  return (
    <Sheet title="¿Cancelar compra?" onClose={onClose}>
      <Text style={[styles.text, { color: colors.textMuted }]}>
        {purchase.purchaseNumber} de {purchase.supplier.name} por {money.format(purchase.total)}. Esta acción no se
        puede deshacer.
      </Text>
      <Button title="Sí, cancelar" variant="destructive" loading={loading} onPress={onConfirm} />
      <Button title="No, mantener" variant="outline" disabled={loading} onPress={onClose} />
    </Sheet>
  );
}

const styles = StyleSheet.create({ text: { fontSize: 14 } });
