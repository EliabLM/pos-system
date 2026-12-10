import type { PendingSale } from '@pos/dto-types';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import { day } from '@/features/sales/format';
import { useMe } from '@/features/session/app-session';
import { isOutcomeUnknown } from '@/features/session/idempotent-mutation';
import { failureOf } from '@/features/shift/failure';
import { dateTime, money } from '@/features/shift/format';
import { Row } from '@/features/shift/row';
import { Button } from '@/ui/button';
import { Card } from '@/ui/screen';
import { useColors } from '@/ui/theme';
import { missingText, pendingStatusLabel } from './format';
import { usePendingSale, useWithdrawPendingSale } from './use-pending-sales';

/** One venta pendiente de aprobación: what it asks for, what is missing and, while it waits, withdraw it. */
export function PendingSaleScreen() {
  const colors = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const pending = usePendingSale(id);

  if (pending.data) return <Detail pending={pending.data} />;
  if (pending.isPending) {
    return (
      <View style={[styles.fill, styles.center, { backgroundColor: colors.page }]}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }
  return (
    <View style={[styles.fill, styles.message, { backgroundColor: colors.page }]}>
      <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
        {failureOf(pending.error)}
      </Text>
      <Button title="Reintentar" loading={pending.isFetching} onPress={() => void pending.refetch()} />
    </View>
  );
}

function Detail({ pending }: { pending: PendingSale }) {
  const colors = useColors();
  const { data: me } = useMe();
  const heading = [styles.subtitle, { color: colors.text }];
  const shortageOf = new Map(pending.shortages.map((shortage) => [shortage.productId, shortage]));
  const mine = me?.user.id === pending.requestedBy.id;

  return (
    <ScrollView style={{ backgroundColor: colors.page }} contentContainerStyle={styles.content}>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
        Venta pendiente de aprobación
      </Text>

      <Card>
        <Row label="Estado" value={pendingStatusLabel(pending.status)} />
        {pending.reason && <Text style={{ color: colors.textMuted }}>{pending.reason}</Text>}
        <Row label="Pedida" value={dateTime.format(new Date(pending.requestedAt))} />
        <Row label="Pidió" value={pending.requestedBy.name} />
        <Row label="Forma de pago" value={pending.saleStatus === 'PAID' ? 'Pagada' : 'A crédito'} />
        {pending.dueDate && <Row label="Vence" value={day(pending.dueDate)} />}
        <Row label="Tienda" value={pending.store.name} />
        <Row label="Vendedor" value={pending.seller.name} />
        <Row label="Cliente" value={pending.customer?.name ?? 'Sin cliente'} />
      </Card>

      {pending.status === 'PENDING' && (
        <Text style={{ color: colors.textMuted }}>
          No se cobra ni se entrega nada hasta que el propietario la apruebe.
        </Text>
      )}

      <Card>
        <Text accessibilityRole="header" style={heading}>
          Productos
        </Text>
        {pending.items.map((item) => {
          const shortage = shortageOf.get(item.productId);
          return (
            <View key={item.id} style={styles.line}>
              <View style={styles.lineText}>
                <Text style={[styles.name, { color: colors.text }]}>{item.productName}</Text>
                <Text style={{ color: colors.textMuted }}>
                  {item.quantity} × {money.format(item.unitPrice)}
                </Text>
                {shortage && (
                  <Text style={{ color: colors.destructive }}>{missingText(shortage.requested, shortage.available)}</Text>
                )}
              </View>
              <Text style={{ color: colors.text }}>{money.format(item.subtotal)}</Text>
            </View>
          );
        })}
        <Row label="Total" value={money.format(pending.total)} />
      </Card>

      <Card>
        <Text accessibilityRole="header" style={heading}>
          Pagos propuestos
        </Text>
        {pending.payments.length === 0 && <Text style={{ color: colors.textMuted }}>Sin pagos</Text>}
        {pending.payments.map((payment) => (
          <Row key={payment.id} label={payment.paymentMethod.name} value={money.format(payment.amount)} />
        ))}
      </Card>

      {pending.notes && (
        <Card>
          <Text accessibilityRole="header" style={heading}>
            Notas
          </Text>
          <Text style={{ color: colors.text }}>{pending.notes}</Text>
        </Card>
      )}

      {pending.status === 'PENDING' && mine && <Withdraw id={pending.id} />}
    </ScrollView>
  );
}

/** Withdraw the request, after confirming it. */
function Withdraw({ id }: { id: string }) {
  const colors = useColors();
  const withdraw = useWithdrawPendingSale();
  const [open, setOpen] = useState(false);

  if (!open) return <Button title="Retirar solicitud" variant="outline" onPress={() => setOpen(true)} />;

  const retry = withdraw.isError && isOutcomeUnknown(withdraw.error);
  return (
    <Card>
      <Text accessibilityRole="header" style={[styles.subtitle, { color: colors.text }]}>
        ¿Retirar la solicitud?
      </Text>
      <Text style={{ color: colors.textMuted }}>La venta queda cancelada y no se registra nada.</Text>
      {withdraw.isError && (
        <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
          {failureOf(withdraw.error)}
        </Text>
      )}
      <Button title={retry ? 'Reintentar' : 'Sí, retirar'} loading={withdraw.isPending} onPress={() => withdraw.mutate(id)} />
      {!withdraw.isPending && (
        <Button
          title="No retirar"
          variant="outline"
          onPress={() => {
            withdraw.reset();
            setOpen(false);
          }}
        />
      )}
    </Card>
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
