import type { StockMovementDetail } from '@pos/dto-types';
import { router } from 'expo-router';
import { Modal, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { announce } from '@/features/expenses/notice';
import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { changeOf, momentOf, signed, typeLabel, units } from './format';
import { useDeleteMovement } from './use-movements';

export function DeleteMovement({ movement, onClose }: { movement: StockMovementDetail; onClose: () => void }) {
  const colors = useColors();
  const remove = useDeleteMovement(movement.id, movement.product.id);
  const close = () => {
    if (!remove.isPending) onClose();
  };

  return (
    <Modal transparent animationType="slide" onRequestClose={close}>
      <View style={styles.backdrop} />
      <SafeAreaView edges={['bottom']} style={[styles.sheet, { backgroundColor: colors.card }]}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          ¿Borrar este movimiento?
        </Text>
        <View style={[styles.summary, { backgroundColor: colors.page, borderColor: colors.border }]}>
          <View style={styles.line}>
            <Text style={[styles.strong, { color: colors.text }]}>{movement.product.name}</Text>
            <Text style={[styles.strong, { color: colors.text }]}>{signed(changeOf(movement))}</Text>
          </View>
          <Text style={{ color: colors.textMuted }}>
            {typeLabel(movement.type)} · {momentOf(movement)}
          </Text>
        </View>
        <Text style={{ color: colors.textMuted }}>
          El stock vuelve a {movement.previousStock} {units(movement.previousStock)}. El borrado queda en la Bitácora
          con tu nombre.
        </Text>
        {remove.error && (
          <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
            No se pudo borrar el movimiento. {failureOf(remove.error)}
          </Text>
        )}
        <Button
          title="Sí, borrar"
          variant="destructive"
          loading={remove.isPending}
          onPress={() =>
            remove.mutate(undefined, {
              onSuccess: () => {
                onClose();
                announce('Movimiento borrado');
                router.dismissTo('/inventory');
              },
            })
          }
        />
        <Button title="Cancelar" variant="outline" onPress={close} />
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: {
    padding: 16,
    gap: 12,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
  },
  title: { fontSize: 20, fontWeight: '600' },
  summary: { borderWidth: 1, borderRadius: radius.card, padding: 12, gap: 2 },
  strong: { fontSize: 15, fontWeight: '600' },
  line: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 },
});
