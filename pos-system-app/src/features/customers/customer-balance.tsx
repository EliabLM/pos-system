import type { CustomerBalance } from '@pos/dto-types';
import { router } from 'expo-router';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { day } from '@/features/sales/format';
import { failureOf } from '@/features/shift/failure';
import { dateTime, money } from '@/features/shift/format';
import { Row } from '@/features/shift/row';
import { Button } from '@/ui/button';
import { Card } from '@/ui/screen';
import { radius, useColors } from '@/ui/theme';
import { useCustomerBalance } from './use-customer';

/** What the customer owes: its ventas a crédito, the vencidas marked, and its abonos. */
export function CustomerBalanceSection({ customerId }: { customerId: string }) {
  const colors = useColors();
  const balance = useCustomerBalance(customerId);

  if (balance.data) return <Balance balance={balance.data} />;
  return (
    <Card>
      {balance.isPending ? (
        <ActivityIndicator color={colors.primary} />
      ) : (
        <>
          <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
            {failureOf(balance.error)}
          </Text>
          <Button title="Reintentar" loading={balance.isFetching} onPress={() => void balance.refetch()} />
        </>
      )}
    </Card>
  );
}

function Balance({ balance }: { balance: CustomerBalance }) {
  const colors = useColors();
  const heading = [styles.heading, { color: colors.text }];

  return (
    <>
      <Card>
        <Row label="Saldo por cobrar" value={money.format(balance.balance)} />
      </Card>

      <Card>
        <Text accessibilityRole="header" style={heading}>
          Ventas a crédito
        </Text>
        {balance.sales.length === 0 && (
          <Text style={{ color: colors.textMuted }}>No tiene ventas a crédito por cobrar</Text>
        )}
        {balance.sales.map((sale) => (
          <CreditSale key={sale.id} sale={sale} />
        ))}
      </Card>

      <Card>
        <Text accessibilityRole="header" style={heading}>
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
      </Card>
    </>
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
      style={[styles.sale, { borderColor: sale.overdue ? colors.destructive : colors.border }]}>
      <View style={styles.line}>
        <Text style={[styles.name, { color: colors.text }]}>{sale.saleNumber}</Text>
        <Text style={[styles.name, { color: colors.text }]}>{owes}</Text>
      </View>
      {sale.overdue && <Text style={[styles.badge, { color: colors.destructive }]}>Vencida</Text>}
      {sale.dueDate && (
        <Text style={{ color: sale.overdue ? colors.destructive : colors.textMuted }}>
          {sale.overdue ? 'Venció' : 'Vence'} el {day(sale.dueDate)}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  heading: { fontSize: 16, fontWeight: '600' },
  sale: { borderWidth: 1, borderRadius: radius.control, padding: 12, gap: 4 },
  line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  text: { flex: 1, gap: 2 },
  name: { fontSize: 15, fontWeight: '500' },
  badge: { fontSize: 13, fontWeight: '600' },
});
