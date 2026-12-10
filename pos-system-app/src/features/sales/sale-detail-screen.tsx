import type { Sale } from '@pos/dto-types';
import { useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import { failureOf } from '@/features/shift/failure';
import { dateTime, money } from '@/features/shift/format';
import { Row } from '@/features/shift/row';
import { Button } from '@/ui/button';
import { Card } from '@/ui/screen';
import { useColors } from '@/ui/theme';
import { AbonoForm } from './abono-form';
import { CancelSale } from './cancel-sale';
import { day, statusLabel } from './format';
import { useSale } from './use-sales';

/** One sale: a venta a crédito takes abonos here, and anular sits at the bottom while it is not cancelled. */
export function SaleDetailScreen() {
  const colors = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const sale = useSale(id);

  if (sale.data) return <Detail sale={sale.data} />;
  if (sale.isPending) {
    return (
      <View style={[styles.fill, styles.center, { backgroundColor: colors.page }]}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }
  return (
    <View style={[styles.fill, styles.message, { backgroundColor: colors.page }]}>
      <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
        {failureOf(sale.error)}
      </Text>
      <Button title="Reintentar" loading={sale.isFetching} onPress={() => void sale.refetch()} />
    </View>
  );
}

function Detail({ sale }: { sale: Sale }) {
  const colors = useColors();
  const heading = [styles.subtitle, { color: colors.text }];

  return (
    <ScrollView
      style={{ backgroundColor: colors.page }}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled">
      <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
        Venta {sale.saleNumber}
      </Text>

      <Card>
        <Row label="Estado" value={statusLabel(sale)} />
        {sale.approvedWithoutStock && <Text style={{ color: colors.primary }}>Aprobada sin stock</Text>}
        <Row label="Fecha" value={dateTime.format(new Date(sale.saleDate))} />
        {sale.status === 'CREDIT' && sale.dueDate && (
          <Row label={sale.overdue ? 'Venció' : 'Vence'} value={day(sale.dueDate)} />
        )}
        <Row label="Tienda" value={sale.store.name} />
        <Row label="Vendedor" value={sale.seller.name} />
        <Row label="Cliente" value={sale.customer?.name ?? 'Sin cliente'} />
        <Row label="Registrada por" value={sale.createdBy.name} />
      </Card>

      <Card>
        <Text accessibilityRole="header" style={heading}>
          Productos
        </Text>
        {sale.items.map((item) => (
          <View key={item.id} style={styles.line}>
            <View style={styles.lineText}>
              <Text style={[styles.name, { color: colors.text }]}>{item.productName}</Text>
              <Text style={{ color: colors.textMuted }}>
                {item.quantity} × {money.format(item.unitPrice)}
              </Text>
            </View>
            <Text style={{ color: colors.text }}>{money.format(item.subtotal)}</Text>
          </View>
        ))}
      </Card>

      <Card>
        <Text accessibilityRole="header" style={heading}>
          Pagos
        </Text>
        {sale.payments.length === 0 && <Text style={{ color: colors.textMuted }}>Sin pagos</Text>}
        {sale.payments.map((payment) => (
          <View key={payment.id} style={styles.line}>
            <View style={styles.lineText}>
              <Text style={[styles.name, { color: colors.text }]}>{payment.paymentMethod.name}</Text>
              <Text style={{ color: colors.textMuted }}>
                {[dateTime.format(new Date(payment.paymentDate)), payment.reference].filter(Boolean).join(' · ')}
              </Text>
            </View>
            <Text style={{ color: colors.text }}>{money.format(payment.amount)}</Text>
          </View>
        ))}
      </Card>

      <Card>
        <Row label="Total" value={money.format(sale.total)} />
        <Row label="Pagado" value={money.format(sale.paid)} />
        <Row label="Saldo por cobrar" value={money.format(sale.balance)} />
      </Card>

      <AbonoForm key={sale.id} sale={sale} />

      {sale.notes && (
        <Card>
          <Text accessibilityRole="header" style={heading}>
            Notas
          </Text>
          <Text style={{ color: colors.text }}>{sale.notes}</Text>
        </Card>
      )}

      {sale.status !== 'CANCELLED' && <CancelSale sale={sale} />}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center' },
  message: { padding: 24, gap: 16 },
  content: { padding: 16, gap: 12, width: '100%', maxWidth: 432, alignSelf: 'center' },
  title: { fontSize: 20, fontWeight: '600' },
  subtitle: { fontSize: 16, fontWeight: '600' },
  line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  lineText: { flex: 1, gap: 2 },
  name: { fontSize: 15, fontWeight: '500' },
});
