import type { Sale } from '@pos/dto-types';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import { RecoverySheet } from '@/features/accounts-receivable/recovery-sheet';
import { isPastDueDay, lastRecoveredAt, type WriteOffView } from '@/features/accounts-receivable/write-off';
import { RecoveredNotice, UndoWriteOffSheet, WriteOffSheet, WrittenOffBanner, type WriteOffSubject } from '@/features/accounts-receivable/write-off-sheets';
import { Notice } from '@/features/expenses/notice';
import { useKnownRole } from '@/features/session/app-session';
import { failureOf } from '@/features/shift/failure';
import { dateTime, money } from '@/features/shift/format';
import { Row } from '@/features/shift/row';
import { Button } from '@/ui/button';
import { Card } from '@/ui/screen';
import { radius, useColors } from '@/ui/theme';
import { AbonoForm } from './abono-form';
import { CancelSale } from './cancel-sale';
import { day, statusLabel } from './format';
import { PaymentsCard } from './payments-card';
import { useSale } from './use-sales';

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
  const owner = useKnownRole() === 'OWNER';
  const [sheet, setSheet] = useState<'write' | 'undo' | null>(null);
  const [recovering, setRecovering] = useState<WriteOffView | null>(null);
  const [abonoInDoubt, setAbonoInDoubt] = useState(false);
  const customerName = sale.customer?.name ?? 'Sin cliente';
  const subject: WriteOffSubject = {
    kind: 'SALE',
    id: sale.id,
    saleNumber: sale.saleNumber,
    customerName,
    balance: sale.balance,
    paid: sale.paid,
  };
  const canWriteOff = owner && sale.status === 'CREDIT' && sale.balance > 0 && !sale.writeOff && !abonoInDoubt;

  return (
    <View style={[styles.fill, { backgroundColor: colors.page }]}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled">
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          Venta {sale.saleNumber}
        </Text>

        {sale.status === 'CANCELLED' && sale.payments.length > 0 && (
          <View style={[styles.banner, { backgroundColor: colors.track }]}>
            <Text style={{ color: colors.textMuted }}>
              <Text style={[styles.name, { color: colors.text }]}>Venta anulada.</Text> Sus abonos ya no se pueden
              modificar.
            </Text>
          </View>
        )}

        {sale.writeOff && sale.balance > 0 && (
          <WrittenOffBanner writeOff={sale.writeOff} onUndo={owner ? () => setSheet('undo') : null} />
        )}
        {sale.writeOff && sale.balance === 0 && (
          <RecoveredNotice kind="SALE" writeOff={sale.writeOff} lastRecoveredAt={lastRecoveredAt(sale.payments)} />
        )}

        <Card>
          <Row label="Estado" value={statusLabel(sale)} />
          {sale.approvedWithoutStock && <Text style={{ color: colors.primary }}>Aprobada sin stock</Text>}
          <Row label="Fecha" value={dateTime.format(new Date(sale.saleDate))} />
          {sale.status === 'CREDIT' && sale.dueDate && (
            <Row label={sale.writeOff ? 'Vencía' : sale.overdue ? 'Venció' : 'Vence'} value={day(sale.dueDate)} />
          )}
          <Row label="Tienda" value={sale.store.name} />
          <Row label="Vendedor" value={sale.seller.name} />
          <Row label="Cliente" value={sale.customer?.name ?? 'Sin cliente'} />
          <Row label="Registrada por" value={sale.createdBy.name} />
        </Card>

        <PaymentsCard sale={sale} />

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

        {sale.writeOff && !abonoInDoubt ? (
          sale.balance > 0 && (
            <Card>
              <Button title="Recibir abono" onPress={() => setRecovering(sale.writeOff)} />
            </Card>
          )
        ) : (
          <AbonoForm key={sale.id} sale={sale} onDoubt={setAbonoInDoubt} />
        )}
        {canWriteOff && <Button title="Dar por perdido" variant="danger" onPress={() => setSheet('write')} />}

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
      <Notice />
      {sheet === 'write' && <WriteOffSheet subject={subject} onClose={() => setSheet(null)} />}
      {sheet === 'undo' && (
        <UndoWriteOffSheet
          subject={subject}
          dueDate={sale.dueDate}
          overdue={isPastDueDay(sale.dueDate)}
          onClose={() => setSheet(null)}
        />
      )}
      {recovering && (
        <RecoverySheet
          subject={{ kind: 'SALE', id: sale.id, title: sale.saleNumber, writeOff: sale.writeOff ?? recovering }}
          onClose={() => setRecovering(null)}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center' },
  message: { padding: 24, gap: 16 },
  banner: { padding: 14, borderRadius: radius.card },
  content: { padding: 16, gap: 12, width: '100%', maxWidth: 432, alignSelf: 'center' },
  title: { fontSize: 20, fontWeight: '600' },
  subtitle: { fontSize: 16, fontWeight: '600' },
  line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  lineText: { flex: 1, gap: 2 },
  name: { fontSize: 15, fontWeight: '500' },
});
