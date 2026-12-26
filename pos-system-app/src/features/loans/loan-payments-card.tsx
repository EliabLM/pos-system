import type { LoanDetail, LoanPayment } from '@pos/dto-types';
import { SymbolView } from 'expo-symbols';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { shortDay } from '@/features/expenses/format';
import { photosOf } from '@/features/purchases/receipt-photos';
import { useReceiptsEnabled } from '@/features/purchases/use-receipt-photos';
import { radius, useColors } from '@/ui/theme';
import { loanMoney } from './loan-draft';

export const dayOnly = (day: string) => shortDay(day).slice(0, -5);

export const paymentsCount = (count: number) => (count === 1 ? '1 pago' : `${count} pagos`);

interface Props {
  loan: LoanDetail;
  onEdit: (payment: LoanPayment) => void;
  onReceipts: (payment: LoanPayment) => void;
}

function ReceiptMark({ payment, onPress }: { payment: LoanPayment; onPress: () => void }) {
  const colors = useColors();
  const total = payment.receipts.length;
  const day = shortDay(payment.paymentDate);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={total > 0 ? `Soporte del pago del ${day}: ${photosOf(total)}` : `Agregar soporte al pago del ${day}`}
      hitSlop={{ top: 6, bottom: 6 }}
      onPress={onPress}
      style={styles.mark}>
      <SymbolView
        name={total > 0 ? { ios: 'photo', android: 'image', web: 'image' } : { ios: 'camera', android: 'photo_camera', web: 'photo_camera' }}
        tintColor={colors.textMuted}
        size={20}
      />
      {total > 0 && <Text style={{ color: colors.textMuted, fontSize: 14 }}>{total}</Text>}
    </Pressable>
  );
}

export function LoanPaymentsCard({ loan, onEdit, onReceipts }: Props) {
  const colors = useColors();
  const receipts = useReceiptsEnabled();
  if (loan.payments.length === 0) return null;
  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.head}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          Pagos
        </Text>
        <Text style={{ color: colors.textMuted, fontSize: 13 }}>{paymentsCount(loan.payments.length)}</Text>
      </View>
      {loan.payments.map((payment) => (
        <View key={payment.id} style={[styles.row, { borderTopColor: colors.border }]}>
          <View style={styles.text}>
            <Text style={[styles.main, { color: colors.text }]}>{`${dayOnly(payment.paymentDate)} · ${payment.paymentMethod.name}`}</Text>
            <Text style={{ color: colors.textMuted, fontSize: 13 }}>
              {payment.kind === 'PREPAYMENT'
                ? 'Abono a capital'
                : `Capital ${loanMoney.format(payment.capital)} · intereses ${loanMoney.format(payment.interest)}`}
            </Text>
          </View>
          <Text style={[styles.amount, { color: colors.text }]}>{loanMoney.format(payment.amount)}</Text>
          {receipts && <ReceiptMark payment={payment} onPress={() => onReceipts(payment)} />}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Corregir ${payment.kind === 'PREPAYMENT' ? 'abono' : 'pago'} del ${shortDay(payment.paymentDate)}`}
            hitSlop={8}
            onPress={() => onEdit(payment)}
            style={styles.mark}>
            <SymbolView name={{ ios: 'pencil', android: 'edit', web: 'edit' }} tintColor={colors.textMuted} size={18} />
          </Pressable>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: radius.card, padding: 14, gap: 6 },
  head: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  title: { fontSize: 16, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 10, borderTopWidth: 1 },
  text: { flex: 1, gap: 2 },
  main: { fontSize: 15, fontWeight: '500' },
  amount: { fontSize: 15, fontWeight: '700' },
  mark: { minWidth: 36, minHeight: 36, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3 },
});
