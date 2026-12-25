import type { Purchase, SupplierDiscount, SupplierPayment } from '@pos/dto-types';
import { StyleSheet, Text, View } from 'react-native';

import { Sheet } from '@/features/products/sheet';
import { announce } from '@/features/expenses/notice';
import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { reopenedInstallments, reopenedText } from './payment-plan';
import { balanceAfterDiscountDelete } from './purchase-discounts';
import { balanceAfterDelete, payableNow, purchaseMoney } from './purchase-payments';
import { purchaseName } from './opening-balance';
import { purchaseDayOf } from './status';
import { useDeleteDiscount, useDeletePayment } from './use-purchase-payables';

interface ConfirmProps {
  title: string;
  name: string;
  detail: string;
  amount: number;
  text: string;
  loading: boolean;
  error: Error | null;
  onConfirm: () => void;
  onClose: () => void;
}

function ConfirmDelete({ title, name, detail, amount, text, loading, error, onConfirm, onClose }: ConfirmProps) {
  const colors = useColors();
  return (
    <Sheet title={title} onClose={onClose}>
      <View style={[styles.summary, { backgroundColor: colors.track }]}>
        <View style={styles.summaryText}>
          <Text style={[styles.name, { color: colors.text }]}>{name}</Text>
          <Text style={{ color: colors.textMuted, fontSize: 13 }}>{detail}</Text>
        </View>
        <Text style={[styles.name, { color: colors.text }]}>{purchaseMoney(amount)}</Text>
      </View>
      <Text style={{ color: colors.textMuted, fontSize: 14 }}>{text}</Text>
      {error && (
        <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
          {failureOf(error)}
        </Text>
      )}
      <Button title="Borrar" variant="destructive" loading={loading} onPress={onConfirm} />
      <Button title="No" variant="outline" disabled={loading} onPress={onClose} />
    </Sheet>
  );
}

export function DeletePaymentSheet({ purchase, payment, onClose }: { purchase: Purchase; payment: SupplierPayment; onClose: () => void }) {
  const remove = useDeletePayment(purchase.id);
  const advance = purchase.status === 'PENDING';
  const after = balanceAfterDelete(purchase, payment.amount);
  const reopened = reopenedText(reopenedInstallments(purchase, payment.id, new Date()), purchaseDayOf);
  const name = purchaseName(purchase);
  const subject = advance ? `Lo que falta por pagar de ${purchase.purchaseNumber}` : name.balanceOf;

  return (
    <ConfirmDelete
      title={advance ? '¿Borrar este anticipo?' : '¿Borrar este pago?'}
      name={payment.paymentMethod.name}
      detail={[purchaseDayOf(payment.paymentDate), payment.notes].filter(Boolean).join(' · ')}
      amount={payment.amount}
      text={`${subject} vuelve a ${purchaseMoney(after)}${reopened ? ` y ${reopened}` : ''}. El borrado queda en la Bitácora.`}
      loading={remove.isPending}
      error={remove.error}
      onClose={onClose}
      onConfirm={() =>
        remove.mutate(payment.id, {
          onSuccess: (saved) => {
            announce(
              saved.status === 'PENDING'
                ? `Anticipo borrado. Faltará al recibirla: ${purchaseMoney(payableNow(saved) ?? 0)}.`
                : `Pago borrado. Saldo: ${purchaseMoney(saved.balance)}.`,
            );
            onClose();
          },
        })
      }
    />
  );
}

export function DeleteDiscountSheet({ purchase, discount, onClose }: { purchase: Purchase; discount: SupplierDiscount; onClose: () => void }) {
  const remove = useDeleteDiscount(purchase.id);
  return (
    <ConfirmDelete
      title="¿Borrar esta rebaja?"
      name={discount.reason}
      detail={purchaseDayOf(discount.discountDate)}
      amount={discount.amount}
      text={`${purchaseName(purchase).balanceOf} vuelve a ${purchaseMoney(balanceAfterDiscountDelete(purchase, discount.amount))}. El borrado queda en la Bitácora.`}
      loading={remove.isPending}
      error={remove.error}
      onClose={onClose}
      onConfirm={() =>
        remove.mutate(discount.id, {
          onSuccess: (saved) => {
            announce(`Rebaja borrada. Saldo: ${purchaseMoney(saved.balance)}.`);
            onClose();
          },
        })
      }
    />
  );
}

const styles = StyleSheet.create({
  summary: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, borderRadius: radius.control, padding: 12 },
  summaryText: { flex: 1, gap: 2 },
  name: { fontSize: 15, fontWeight: '600' },
});
