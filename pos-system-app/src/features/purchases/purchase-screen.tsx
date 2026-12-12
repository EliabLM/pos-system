import type { Purchase } from '@pos/dto-types';
import { useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import { failureOf } from '@/features/shift/failure';
import { dateTime, money } from '@/features/shift/format';
import { Row } from '@/features/shift/row';
import { Button } from '@/ui/button';
import { Card } from '@/ui/screen';
import { useColors } from '@/ui/theme';
import { NewStock } from './new-stock';
import { ReceivePurchase } from './receive-purchase';
import { usePurchase } from './use-purchases';
import { useReceivePurchase } from './use-receive-purchase';

const STATUS_LABELS: Record<Purchase['status'], string> = {
  PENDING: 'Pendiente',
  RECEIVED: 'Recibida',
  CANCELLED: 'Cancelada',
};

export function PurchaseScreen() {
  const colors = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const purchase = usePurchase(id);

  if (purchase.isPending) {
    return (
      <View style={[styles.fill, styles.center, { backgroundColor: colors.page }]}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }
  const failure = purchase.isError && (
    <>
      <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
        {failureOf(purchase.error)}
      </Text>
      <Button title="Reintentar" loading={purchase.isFetching} onPress={() => void purchase.refetch()} />
    </>
  );
  if (!purchase.data) {
    return <View style={[styles.fill, styles.message, { backgroundColor: colors.page }]}>{failure}</View>;
  }
  return <Detail purchase={purchase.data} notice={failure} />;
}

function Detail({ purchase, notice }: { purchase: Purchase; notice: React.ReactNode }) {
  const colors = useColors();
  const receive = useReceivePurchase();
  const products = [...new Map(purchase.items.map((item) => [item.productId, item.productName]))];

  return (
    <ScrollView
      style={{ backgroundColor: colors.page }}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled">
      {notice}
      <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
        Compra {purchase.purchaseNumber}
      </Text>
      <Card>
        <Row label="Estado" value={STATUS_LABELS[purchase.status]} />
        <Row label="Proveedor" value={purchase.supplier.name} />
        <Row label="Fecha" value={dateTime.format(new Date(purchase.purchaseDate))} />
        {purchase.notes && <Text style={{ color: colors.textMuted }}>{purchase.notes}</Text>}
      </Card>
      <Card>
        {purchase.items.map((item) => (
          <View key={item.id} style={styles.item}>
            <View style={styles.itemText}>
              <Text style={[styles.name, { color: colors.text }]}>{item.productName}</Text>
              <Text style={{ color: colors.textMuted }}>
                {item.quantity} × {money.format(item.unitCost)}
              </Text>
            </View>
            <Text style={[styles.name, { color: colors.text }]}>{money.format(item.subtotal)}</Text>
          </View>
        ))}
        <Row label="Total" value={money.format(purchase.total)} />
      </Card>
      {receive.isError && (
        <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
          {failureOf(receive.error)}
        </Text>
      )}
      {purchase.status === 'PENDING' && <ReceivePurchase id={purchase.id} receive={receive} />}
      {receive.isSuccess && (
        <Card>
          <Text style={[styles.name, { color: colors.text }]}>Compra recibida. El stock quedó así:</Text>
          {products.map(([productId, name]) => (
            <NewStock key={productId} productId={productId} name={name} />
          ))}
        </Card>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center' },
  message: { padding: 24, gap: 16 },
  content: { padding: 16, gap: 12, width: '100%', maxWidth: 432, alignSelf: 'center' },
  title: { fontSize: 20, fontWeight: '600' },
  item: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  itemText: { flex: 1, gap: 2 },
  name: { fontSize: 15, fontWeight: '500' },
});
