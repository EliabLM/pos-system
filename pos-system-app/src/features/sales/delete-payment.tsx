import type { Sale } from '@pos/dto-types';
import { Modal, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { announce } from '@/features/expenses/notice';
import { InDoubt } from '@/features/session/in-doubt';
import { useLeaveWarning } from '@/features/session/leave-warning';
import { failureOf } from '@/features/shift/failure';
import { money } from '@/features/shift/format';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { paymentDay } from './format';
import { rereadAfterAbono } from './use-abono';
import { useDeletePayment } from './use-payment-changes';

interface DeletePaymentProps {
  saleId: string;
  payment: Sale['payments'][number];
  balanceAfter: number;
  onClose: () => void;
}

export function DeletePayment({ saleId, payment, balanceAfter, onClose }: DeletePaymentProps) {
  const colors = useColors();
  const remove = useDeletePayment(saleId);
  useLeaveWarning(remove.locked);
  const close = () => {
    if (!remove.locked) onClose();
  };
  const done = () => {
    onClose();
    announce('Abono eliminado');
  };
  const detail = [
    paymentDay.format(new Date(payment.paymentDate)),
    payment.reference ? `Ref. ${payment.reference}` : null,
  ];

  return (
    <Modal transparent animationType="slide" onRequestClose={close}>
      <View style={styles.backdrop} />
      <SafeAreaView edges={['bottom']} style={[styles.sheet, { backgroundColor: colors.card }]}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          ¿Eliminar este abono?
        </Text>
        <View style={[styles.summary, { backgroundColor: colors.page, borderColor: colors.border }]}>
          <View style={styles.line}>
            <Text style={[styles.strong, { color: colors.text }]}>{payment.paymentMethod.name}</Text>
            <Text style={[styles.strong, { color: colors.text }]}>{money.format(payment.amount)}</Text>
          </View>
          <Text style={{ color: colors.textMuted }}>{detail.filter(Boolean).join(' · ')}</Text>
        </View>
        <Text style={{ color: colors.textMuted }}>
          El saldo por cobrar vuelve a {money.format(balanceAfter)}. El borrado queda en la Bitácora con tu nombre.
        </Text>
        {remove.error && (
          <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
            {failureOf(remove.error)}
          </Text>
        )}
        {remove.inDoubt ? (
          <InDoubt
            write={remove}
            review="los pagos de la venta"
            reread={() => rereadAfterAbono(saleId)}
            onRetry={() => remove.retry({ onSuccess: done })}
            onDiscarded={onClose}
          />
        ) : (
          <>
            <Button
              title="Eliminar"
              variant="destructive"
              loading={remove.isPending}
              onPress={() => remove.mutate(payment.id, { onSuccess: done })}
            />
            {!remove.isPending && <Button title="No" variant="outline" onPress={close} />}
          </>
        )}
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
  line: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 },
  strong: { fontSize: 15, fontWeight: '600' },
});
