import type { LoanDetail, LoanPayment } from '@pos/dto-types';
import { StyleSheet, Text, View } from 'react-native';

import { shortDay } from '@/features/expenses/format';
import { announce } from '@/features/expenses/notice';
import { Sheet } from '@/features/products/sheet';
import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { loanMoney } from './loan-draft';
import { savedPaymentText } from './loan-payments';
import { useDeleteLoanPayment } from './use-loans';

const cents = (value: number) => Math.round(value * 100);

export function DeleteLoanPayment({ loan, payment, onClose }: { loan: LoanDetail; payment: LoanPayment; onClose: () => void }) {
  const colors = useColors();
  const remove = useDeleteLoanPayment(loan.id);
  const after = (cents(loan.outstanding) + cents(payment.capital)) / 100;

  return (
    <Sheet title="¿Borrar este pago?" onClose={() => !remove.isPending && onClose()}>
      <View style={[styles.summary, { backgroundColor: colors.track }]}>
        <View style={styles.text}>
          <Text style={[styles.name, { color: colors.text }]}>{payment.paymentMethod.name}</Text>
          <Text style={{ color: colors.textMuted, fontSize: 13 }}>
            {[shortDay(payment.paymentDate), payment.notes].filter(Boolean).join(' · ')}
          </Text>
        </View>
        <Text style={[styles.name, { color: colors.text }]}>{loanMoney.format(payment.amount)}</Text>
      </View>
      <Text style={{ color: colors.textMuted, fontSize: 14 }}>
        {`El capital que debes vuelve a ${loanMoney.format(after)}. El borrado queda en la Bitácora.`}
      </Text>
      {remove.error && (
        <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
          {failureOf(remove.error)}
        </Text>
      )}
      <Button
        title="Borrar"
        variant="destructive"
        loading={remove.isPending}
        onPress={() =>
          remove.mutate({ paymentId: payment.id }, {
            onSuccess: ({ loan: saved }) => {
              announce(savedPaymentText(payment.amount, saved, 'borrado'));
              onClose();
            },
          })
        }
      />
      <Button title="No" variant="outline" disabled={remove.isPending} onPress={onClose} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  summary: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, borderRadius: radius.control, padding: 12 },
  text: { flex: 1, gap: 2 },
  name: { fontSize: 15, fontWeight: '600' },
});
