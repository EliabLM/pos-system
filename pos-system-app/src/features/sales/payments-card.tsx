import type { Sale } from '@pos/dto-types';
import { useRouter } from 'expo-router';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { money } from '@/features/shift/format';
import { Row } from '@/features/shift/row';
import { Card } from '@/ui/screen';
import { useColors } from '@/ui/theme';
import { DeletePayment } from './delete-payment';
import { paymentDay } from './format';

type Payment = Sale['payments'][number];

export function PaymentsCard({ sale }: { sale: Sale }) {
  const colors = useColors();
  const router = useRouter();
  const [deleting, setDeleting] = useState<{ payment: Payment; balanceAfter: number } | null>(null);
  const cancelled = sale.status === 'CANCELLED';
  const count = sale.payments.length;

  return (
    <Card>
      <View style={styles.heading}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          Pagos y abonos
        </Text>
        {count > 0 && <Text style={{ color: colors.textMuted }}>{count === 1 ? '1 pago' : `${count} pagos`}</Text>}
      </View>
      {count === 0 && <Text style={{ color: colors.textMuted }}>Sin pagos</Text>}
      {sale.payments.map((payment) => {
        const { name, type } = payment.paymentMethod;
        const detail = [
          paymentDay.format(new Date(payment.paymentDate)),
          payment.reference ? `Ref. ${payment.reference}` : null,
          payment.shiftStatus === 'CLOSED' ? 'turno cerrado' : null,
          payment.recovered ? 'recuperado' : null,
        ];
        return (
          <View key={payment.id} style={[styles.payment, { borderTopColor: colors.border }]}>
            <View style={styles.line}>
              <View style={styles.text}>
                <Text style={[styles.name, { color: colors.text }]}>{name}</Text>
                <Text style={{ color: colors.textMuted }}>{detail.filter(Boolean).join(' · ')}</Text>
              </View>
              <Text style={[styles.name, { color: colors.text }]}>{money.format(payment.amount)}</Text>
              {!cancelled && !payment.lockReason && (
                <View style={styles.actions}>
                  {type !== 'CREDIT' && (
                    <IconAction
                      label={`Editar abono de ${name}`}
                      icon={{ ios: 'pencil', android: 'edit', web: 'edit' }}
                      color={colors.textMuted}
                      onPress={() =>
                        router.push({
                          pathname: '/sales/abono/[paymentId]',
                          params: { paymentId: payment.id, saleId: sale.id },
                        })
                      }
                    />
                  )}
                  <IconAction
                    label={`Eliminar abono de ${name}`}
                    icon={{ ios: 'trash', android: 'delete', web: 'delete' }}
                    color={colors.destructive}
                    onPress={() =>
                      setDeleting({
                        payment,
                        balanceAfter: sale.balance + (type === 'CREDIT' ? 0 : payment.amount),
                      })
                    }
                  />
                </View>
              )}
            </View>
            {!cancelled && payment.lockReason && (
              <View style={styles.lock}>
                <SymbolView
                  name={{ ios: 'info.circle', android: 'info', web: 'info' }}
                  tintColor={colors.textMuted}
                  size={14}
                />
                <Text style={[styles.reason, { color: colors.textMuted }]}>{payment.lockReason}</Text>
              </View>
            )}
          </View>
        );
      })}
      <View style={[styles.totals, { borderTopColor: colors.border }]}>
        <Row label="Total" value={money.format(sale.total)} strong />
        <Row label="Pagado" value={money.format(sale.paid)} />
        <Row label="Saldo por cobrar" value={money.format(sale.balance)} strong color={colors.destructive} />
      </View>
      {deleting && <DeletePayment saleId={sale.id} {...deleting} onClose={() => setDeleting(null)} />}
    </Card>
  );
}

function IconAction({
  label,
  icon,
  color,
  onPress,
}: {
  label: string;
  icon: SymbolViewProps['name'];
  color: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={{ top: 6, bottom: 6 }}
      onPress={onPress}
      style={styles.action}>
      <SymbolView name={icon} tintColor={color} size={20} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  heading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  title: { fontSize: 16, fontWeight: '600' },
  payment: { borderTopWidth: 1, paddingTop: 12, gap: 8 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  text: { flex: 1, gap: 2 },
  name: { fontSize: 15, fontWeight: '500' },
  actions: { flexDirection: 'row', marginRight: -8 },
  action: { width: 32, height: 44, alignItems: 'center', justifyContent: 'center' },
  lock: { flexDirection: 'row', gap: 6 },
  reason: { flex: 1, fontSize: 13 },
  totals: { borderTopWidth: 1, paddingTop: 12, gap: 8 },
});
