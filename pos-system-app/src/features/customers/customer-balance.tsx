import type { CustomerBalance } from '@pos/dto-types';
import { router } from 'expo-router';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { day } from '@/features/sales/format';
import { dateTime, money } from '@/features/shift/format';
import { useColors } from '@/ui/theme';
import { DetailCard } from './detail-card';
import { ReadFailure } from './read-failure';
import { useCustomerBalance } from './use-customer';

export function CustomerBalanceSection({ customerId }: { customerId: string }) {
  const colors = useColors();
  const balance = useCustomerBalance(customerId);

  if (balance.data) return <Owed balance={balance.data} />;
  return (
    <DetailCard>
      {balance.isPending ? <ActivityIndicator color={colors.primary} /> : <ReadFailure read={balance} />}
    </DetailCard>
  );
}

export function CustomerPaymentsSection({ customerId }: { customerId: string }) {
  const colors = useColors();
  const { data: balance } = useCustomerBalance(customerId);

  if (!balance) return null;
  return (
    <DetailCard>
      <Text accessibilityRole="header" style={[styles.heading, { color: colors.text }]}>
        Abonos
      </Text>
      {balance.payments.length === 0 && <Text style={{ color: colors.textMuted }}>Sin abonos</Text>}
      {balance.payments.map((payment) => (
        <View
          key={payment.id}
          accessible
          accessibilityLabel={`Abono de ${money.format(payment.amount)} a la venta ${payment.sale.saleNumber}`}
          style={styles.line}>
          <View style={styles.text}>
            <Text style={[styles.name, { color: colors.text }]}>Venta {payment.sale.saleNumber}</Text>
            <Text style={{ color: colors.textMuted }}>
              {[payment.paymentMethod.name, dateTime.format(new Date(payment.paymentDate)), payment.reference]
                .filter(Boolean)
                .join(' · ')}
            </Text>
          </View>
          <Text style={{ color: colors.text }}>{money.format(payment.amount)}</Text>
        </View>
      ))}
    </DetailCard>
  );
}

function Owed({ balance }: { balance: CustomerBalance }) {
  const colors = useColors();
  const amount = money.format(balance.balance);

  return (
    <DetailCard>
      <View accessible accessibilityLabel={`Saldo por cobrar: ${amount}`} style={styles.line}>
        <Text style={[styles.heading, { color: colors.text }]}>Saldo por cobrar</Text>
        <Text style={[styles.heading, { color: colors.destructive }]}>{amount}</Text>
      </View>
      {balance.sales.length === 0 && (
        <Text style={{ color: colors.textMuted }}>No tiene ventas a crédito por cobrar</Text>
      )}
      {balance.sales.map((sale) => (
        <CreditSale key={sale.id} sale={sale} />
      ))}
    </DetailCard>
  );
}

function CreditSale({ sale }: { sale: CustomerBalance['sales'][number] }) {
  const colors = useColors();
  const owes = `Debe ${money.format(sale.balance)}`;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Venta ${sale.saleNumber}, ${sale.overdue ? 'Vencida, ' : ''}${owes}`}
      onPress={() => router.push({ pathname: '/sales/[id]', params: { id: sale.id } })}
      style={[styles.sale, { borderColor: colors.border }]}>
      <View style={styles.text}>
        <Text style={[styles.name, { color: colors.text }]}>
          {sale.saleNumber} · <Text>{owes}</Text>
        </Text>
        {sale.overdue && <Text style={[styles.badge, { color: colors.destructive }]}>Vencida</Text>}
        {sale.dueDate && (
          <Text style={[styles.small, { color: sale.overdue ? colors.destructive : colors.textMuted }]}>
            {sale.overdue ? 'Venció' : 'Vence'} el {day(sale.dueDate)}
          </Text>
        )}
      </View>
      <Text style={[styles.chevron, { color: colors.textMuted }]}>›</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  heading: { fontSize: 16, fontWeight: '600' },
  sale: { flexDirection: 'row', alignItems: 'center', gap: 12, borderTopWidth: 1, paddingTop: 12, minHeight: 44 },
  line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  text: { flex: 1, gap: 2 },
  name: { fontSize: 15, fontWeight: '500' },
  small: { fontSize: 13 },
  badge: { fontSize: 13, fontWeight: '600' },
  chevron: { fontSize: 22 },
});
