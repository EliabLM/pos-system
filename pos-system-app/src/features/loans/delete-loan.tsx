import type { Loan } from '@pos/dto-types';
import { router } from 'expo-router';
import { Modal, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { shortDay } from '@/features/expenses/format';
import { announce } from '@/features/expenses/notice';
import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { loanMoney } from './loan-draft';
import { useDeleteLoan } from './use-loans';

export function DeleteLoan({ loan, onClose }: { loan: Loan; onClose: () => void }) {
  const colors = useColors();
  const remove = useDeleteLoan(loan.id);
  const close = () => {
    if (!remove.isPending) onClose();
  };

  return (
    <Modal transparent animationType="slide" onRequestClose={close}>
      <View style={styles.backdrop} />
      <SafeAreaView edges={['bottom']} style={[styles.sheet, { backgroundColor: colors.card }]}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          ¿Borrar este préstamo?
        </Text>
        <View style={[styles.summary, { backgroundColor: colors.page, borderColor: colors.border }]}>
          <View style={styles.line}>
            <Text style={[styles.strong, { color: colors.text }]}>{loan.lender}</Text>
            <Text style={[styles.strong, { color: colors.text }]}>{loanMoney.format(loan.principal)}</Text>
          </View>
          <Text style={{ color: colors.textMuted }}>{shortDay(loan.loanDate)}</Text>
        </View>
        <Text style={{ color: colors.textMuted }}>
          Dejará de verse y de sumar a lo que debes. El borrado queda en la Bitácora con tu nombre.
        </Text>
        {remove.error && (
          <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
            No se pudo borrar el préstamo. {failureOf(remove.error)}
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
                announce('Préstamo borrado');
                router.dismissTo('/loans');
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
  strong: { fontSize: 15, fontWeight: '600', flexShrink: 1 },
  line: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 },
});
