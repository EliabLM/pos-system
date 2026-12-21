import type { Purchase } from '@pos/dto-types';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import { OwnerOnly } from '@/features/audit/owner-only';
import { announce, Notice } from '@/features/expenses/notice';
import { failureOf } from '@/features/shift/failure';
import { money } from '@/features/shift/format';
import { Row } from '@/features/shift/row';
import { Button } from '@/ui/button';
import { Card } from '@/ui/screen';
import { useColors } from '@/ui/theme';
import { CancelPurchaseSheet } from './cancel-purchase';
import { ReceivedBelowCost } from './below-cost-received';
import { NewStock } from './new-stock';
import { ReceivePurchase } from './receive-purchase';
import { purchaseDay, STATUS_LABELS, StatusBadge } from './status';
import { useCancelPurchase } from './use-change-purchases';
import { usePurchase } from './use-purchases';
import { useReceivePurchase } from './use-receive-purchase';

export function PurchaseScreen() {
  return (
    <OwnerOnly>
      <FoundPurchase />
    </OwnerOnly>
  );
}

function FoundPurchase() {
  const colors = useColors();
  const { id, warning } = useLocalSearchParams<{ id: string; warning?: string }>();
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
  return <Detail purchase={purchase.data} notice={failure} warning={warning} />;
}

interface DetailProps {
  purchase: Purchase;
  notice: React.ReactNode;
  warning: string | undefined;
}

function Detail({ purchase, notice, warning }: DetailProps) {
  const colors = useColors();
  const receive = useReceivePurchase();
  const cancel = useCancelPurchase();
  const [cancelling, setCancelling] = useState(false);
  const products = [...new Map(purchase.items.map((item) => [item.productId, item.productName]))];

  return (
    <View style={[styles.fill, { backgroundColor: colors.page }]}>
      <ScrollView
        style={{ backgroundColor: colors.page }}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled">
        {notice}
        {warning && purchase.status === 'PENDING' && (
          <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
            {warning}
          </Text>
        )}
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          Compra {purchase.purchaseNumber}
        </Text>
        <Card>
          <View accessible accessibilityLabel={`Estado: ${STATUS_LABELS[purchase.status]}`} style={styles.status}>
            <Text style={{ color: colors.textMuted }}>Estado</Text>
            <StatusBadge status={purchase.status} />
          </View>
          <Row label="Proveedor" value={purchase.supplier.name} />
          <Row label="Fecha" value={purchaseDay(purchase.purchaseDate)} />
          {purchase.notes && <Text style={{ color: colors.textMuted }}>{purchase.notes}</Text>}
        </Card>
        {purchase.status === 'CANCELLED' && (
          <Text style={{ color: colors.textMuted }}>Esta compra se canceló. No movió el inventario.</Text>
        )}
        {receive.isSuccess && (
          <Card>
            <Text style={[styles.name, { color: colors.text }]}>Compra recibida. El stock quedó así:</Text>
            {products.map(([productId, name]) => (
              <NewStock key={productId} productId={productId} name={name} />
            ))}
          </Card>
        )}
        {receive.isSuccess && <ReceivedBelowCost items={receive.data.belowCost} />}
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
        {cancel.isError && (
          <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
            {failureOf(cancel.error)}
          </Text>
        )}
        {purchase.status === 'PENDING' && (
          <>
            <ReceivePurchase id={purchase.id} receive={receive} />
            <Button
              title="Cancelar compra"
              variant="danger"
              disabled={receive.isPending || cancel.isPending}
              onPress={() => setCancelling(true)}
            />
          </>
        )}
      </ScrollView>
      <Notice />
      {cancelling && purchase.status === 'PENDING' && (
        <CancelPurchaseSheet
          purchase={purchase}
          loading={cancel.isPending}
          onClose={() => setCancelling(false)}
          onConfirm={() =>
            cancel.mutate(purchase.id, {
              onSuccess: () => announce('Compra cancelada correctamente'),
              onSettled: () => setCancelling(false),
            })
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  status: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  center: { alignItems: 'center', justifyContent: 'center' },
  message: { padding: 24, gap: 16 },
  content: { padding: 16, gap: 12, width: '100%', maxWidth: 432, alignSelf: 'center' },
  title: { fontSize: 20, fontWeight: '600' },
  item: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  itemText: { flex: 1, gap: 2 },
  name: { fontSize: 15, fontWeight: '500' },
});
