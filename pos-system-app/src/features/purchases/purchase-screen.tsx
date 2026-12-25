import type { Purchase, SupplierDiscount, SupplierPayment } from '@pos/dto-types';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import { dayKey } from '@/features/audit/format';
import { OwnerOnly } from '@/features/audit/owner-only';
import { announce, Notice } from '@/features/expenses/notice';
import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { Card } from '@/ui/screen';
import { useColors } from '@/ui/theme';
import { CancelBlockedSheet } from './cancel-blocked';
import { CancelPurchaseSheet } from './cancel-purchase';
import { ReceivedBelowCost } from './below-cost-received';
import { DeleteDiscountSheet, DeletePaymentSheet } from './delete-sheets';
import { DiscountSheet } from './discount-sheet';
import { NewStock } from './new-stock';
import { PaymentSheet } from './payment-sheet';
import { PlanSheet } from './plan-sheet';
import { ItemsCard, DiscountsCard, PaymentsCard, PlanCard, StateCard } from './purchase-cards';
import { payableNow } from './purchase-payments';
import { ReceivedSheet } from './received-sheet';
import { ReceiveSheet, type Received } from './receive-sheet';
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
  const { id, receive } = useLocalSearchParams<{ id: string; receive?: string }>();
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
  return <Detail purchase={purchase.data} notice={failure} startReceiving={receive === '1'} />;
}

interface DetailProps {
  purchase: Purchase;
  notice: React.ReactNode;
  startReceiving: boolean;
}

type Sheet =
  | { kind: 'payment'; payment?: SupplierPayment }
  | { kind: 'deletePayment'; payment: SupplierPayment }
  | { kind: 'discount'; discount?: SupplierDiscount }
  | { kind: 'deleteDiscount'; discount: SupplierDiscount }
  | { kind: 'plan' }
  | { kind: 'cancel' }
  | { kind: 'blocked' };

function Detail({ purchase, notice, startReceiving }: DetailProps) {
  const colors = useColors();
  const receive = useReceivePurchase();
  const cancel = useCancelPurchase();
  const [asking, setAsking] = useState(startReceiving && purchase.status === 'PENDING');
  const [received, setReceived] = useState<Received | null>(null);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const products = [...new Map(purchase.items.map((item) => [item.productId, item.productName]))];
  const close = () => setSheet(null);
  const pending = purchase.status === 'PENDING';
  const open = purchase.status === 'RECEIVED' && purchase.paymentStatus !== 'NO_PAYMENT_DATA';
  const payable = payableNow(purchase) ?? 0;
  const busy = receive.isPending || cancel.isPending;

  return (
    <View style={[styles.fill, { backgroundColor: colors.page }]}>
      <ScrollView
        style={{ backgroundColor: colors.page }}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled">
        {notice}
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          Compra {purchase.purchaseNumber}
        </Text>
        <StateCard purchase={purchase} />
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
        {purchase.status !== 'CANCELLED' && (
          <PaymentsCard
            purchase={purchase}
            onEdit={(payment) => setSheet({ kind: 'payment', payment })}
            onDelete={(payment) => setSheet({ kind: 'deletePayment', payment })}
          />
        )}
        {open && (purchase.balance > 0 || purchase.plan) && (
          <PlanCard purchase={purchase} onEdit={() => setSheet({ kind: 'plan' })} />
        )}
        {open && (purchase.balance > 0 || purchase.discounts.length > 0) && (
          <DiscountsCard
            purchase={purchase}
            onEdit={(discount) => setSheet({ kind: 'discount', discount })}
            onDelete={(discount) => setSheet({ kind: 'deleteDiscount', discount })}
          />
        )}
        <ItemsCard purchase={purchase} />
        {receive.isError && !(asking && pending) && (
          <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
            {failureOf(receive.error)}
          </Text>
        )}
        {cancel.isError && (
          <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
            {failureOf(cancel.error)}
          </Text>
        )}
      </ScrollView>
      <Notice />
      {(pending || (open && purchase.balance > 0)) && (
        <View style={[styles.bar, { backgroundColor: colors.card, borderTopColor: colors.border }]}>
          {pending && (
            <>
              <Button title="Recibir" disabled={busy} onPress={() => setAsking(true)} />
              <View style={styles.pair}>
                {payable > 0 && (
                  <View style={styles.half}>
                    <Button title="Anticipo" variant="outline" disabled={busy} onPress={() => setSheet({ kind: 'payment' })} />
                  </View>
                )}
                <View style={styles.half}>
                  <Button
                    title="Cancelar compra"
                    variant="outline"
                    disabled={busy}
                    onPress={() => setSheet({ kind: purchase.paid > 0 ? 'blocked' : 'cancel' })}
                  />
                </View>
              </View>
            </>
          )}
          {open && (
            <View style={styles.pair}>
              <View style={styles.half}>
                <Button title="Rebaja" variant="outline" onPress={() => setSheet({ kind: 'discount' })} />
              </View>
              <View style={styles.wide}>
                <Button title="Registrar pago" onPress={() => setSheet({ kind: 'payment' })} />
              </View>
            </View>
          )}
        </View>
      )}
      {asking && pending && (
        <ReceiveSheet
          purchase={purchase}
          receive={receive}
          onClose={() => setAsking(false)}
          onReceived={(done) => {
            setAsking(false);
            setReceived(done);
          }}
        />
      )}
      {received && <ReceivedSheet received={received} today={dayKey(new Date())} onClose={() => setReceived(null)} />}
      {sheet?.kind === 'payment' && (
        <PaymentSheet
          purchase={purchase}
          payment={sheet.payment}
          onDelete={(payment) => setSheet({ kind: 'deletePayment', payment })}
          onClose={close}
        />
      )}
      {sheet?.kind === 'deletePayment' && <DeletePaymentSheet purchase={purchase} payment={sheet.payment} onClose={close} />}
      {sheet?.kind === 'discount' && (
        <DiscountSheet
          purchase={purchase}
          discount={sheet.discount}
          onDelete={(discount) => setSheet({ kind: 'deleteDiscount', discount })}
          onClose={close}
        />
      )}
      {sheet?.kind === 'deleteDiscount' && <DeleteDiscountSheet purchase={purchase} discount={sheet.discount} onClose={close} />}
      {sheet?.kind === 'plan' && <PlanSheet purchase={purchase} onClose={close} />}
      {sheet?.kind === 'blocked' && <CancelBlockedSheet purchase={purchase} onClose={close} />}
      {sheet?.kind === 'cancel' && pending && (
        <CancelPurchaseSheet
          purchase={purchase}
          loading={cancel.isPending}
          onClose={close}
          onConfirm={() =>
            cancel.mutate(purchase.id, {
              onSuccess: () => announce('Compra cancelada correctamente'),
              onSettled: close,
            })
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center' },
  message: { padding: 24, gap: 16 },
  content: { padding: 16, gap: 12, width: '100%', maxWidth: 432, alignSelf: 'center' },
  title: { fontSize: 20, fontWeight: '600' },
  bar: { borderTopWidth: 1, padding: 16, gap: 8 },
  pair: { flexDirection: 'row', gap: 8 },
  half: { flex: 1 },
  wide: { flex: 1.5 },
  name: { fontSize: 15, fontWeight: '500' },
});
