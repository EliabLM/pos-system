import type { CustomerOpeningBalance } from '@pos/dto-types';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { announce, Notice } from '@/features/expenses/notice';
import { Sheet } from '@/features/products/sheet';
import { purchaseMoney } from '@/features/purchases/purchase-payments';
import { useKnownRole } from '@/features/session/app-session';
import { failureOf } from '@/features/shift/failure';
import { Row } from '@/features/shift/row';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { dayText } from '../accounts-payable/figures';
import { Pill, Rows, Section } from '../accounts-payable/payables-ui';
import { bogotaDay, customerName, debtStateOf, paymentTitle } from './figures';
import { DeleteOpeningPaymentSheet, EditOpeningPaymentSheet, ReceiveOpeningPaymentSheet } from './opening-payment-sheets';
import { deleteText } from './opening-balance';
import { RecoverySheet } from './recovery-sheet';
import { isPastDueDay, lastRecoveredAt, type WriteOffView } from './write-off';
import { RecoveredNotice, UndoWriteOffSheet, WriteOffSheet, WrittenOffBanner, type WriteOffSubject } from './write-off-sheets';
import { useOpeningBalance } from './use-accounts-receivable';
import { useDeleteOpeningBalance } from './use-opening-balance';

type Payment = CustomerOpeningBalance['payments'][number];

export function OpeningBalanceScreen() {
  const colors = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const opening = useOpeningBalance(id);

  if (opening.data) {
    const notice = opening.isError && (
      <Text accessibilityRole="alert" style={[styles.notice, { color: colors.destructive }]}>
        {failureOf(opening.error)} Se muestra lo último que se vio.
      </Text>
    );
    return <Detail opening={opening.data} notice={notice} refreshing={opening.isRefetching} onRefresh={() => void opening.refetch()} />;
  }
  return (
    <View style={[styles.fill, styles.message, { backgroundColor: colors.page }]}>
      {opening.isPending ? (
        <ActivityIndicator accessibilityLabel="Cargando el saldo inicial" color={colors.primary} />
      ) : (
        <>
          <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
            {failureOf(opening.error)}
          </Text>
          <Button title="Reintentar" loading={opening.isFetching} onPress={() => void opening.refetch()} />
        </>
      )}
    </View>
  );
}

function Detail({ opening, notice, refreshing, onRefresh }: { opening: CustomerOpeningBalance; notice: React.ReactNode; refreshing: boolean; onRefresh: () => void }) {
  const colors = useColors();
  const [receiving, setReceiving] = useState(false);
  const [editing, setEditing] = useState<Payment | null>(null);
  const [deleting, setDeleting] = useState<Payment | null>(null);
  const [removing, setRemoving] = useState(false);
  const remove = useDeleteOpeningBalance(opening.id);
  const name = customerName(opening.customer);
  const owner = useKnownRole() === 'OWNER';
  const changeable = owner && opening.canChange;
  const [sheet, setSheet] = useState<'write' | 'undo' | null>(null);
  const [recovering, setRecovering] = useState<WriteOffView | null>(null);
  const subject: WriteOffSubject = {
    kind: 'OPENING_BALANCE',
    id: opening.id,
    saleNumber: null,
    customerName: name,
    balance: opening.balance,
    paid: opening.paid,
  };
  const canWriteOff = owner && opening.balance > 0 && !opening.writeOff;

  return (
    <View style={[styles.fill, { backgroundColor: colors.page }]}>
      <Stack.Screen
        options={{
          headerRight: changeable
            ? () => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Editar"
                  hitSlop={8}
                  onPress={() => router.push({ pathname: '/accounts-receivable/opening/[id]/edit', params: { id: opening.id } })}>
                  <Text style={{ color: colors.primary, fontSize: 16 }}>Editar</Text>
                </Pressable>
              )
            : undefined,
        }}
      />
      <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
        {notice}
        <View style={styles.identity}>
          <Text accessibilityRole="header" style={[styles.name, { color: colors.text }]}>
            {`Saldo inicial de ${name}`}
          </Text>
          <Text style={{ color: colors.textMuted }}>Lo que debía antes de POS Ágil · no es una venta</Text>
        </View>

        {opening.writeOff && opening.balance > 0 && (
          <WrittenOffBanner writeOff={opening.writeOff} onUndo={owner ? () => setSheet('undo') : null} />
        )}
        {opening.writeOff && opening.balance === 0 && (
          <RecoveredNotice kind="OPENING_BALANCE" writeOff={opening.writeOff} lastRecoveredAt={lastRecoveredAt(opening.payments)} />
        )}

        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Row label="Tienda" value={opening.store.name} />
          <Row label="Monto" value={purchaseMoney(opening.amount)} />
          <Row label={opening.writeOff ? 'Vencía' : 'Vence'} value={dayText(opening.dueDate, true)} />
          {(opening.state === 'OVERDUE' || (opening.state === 'WRITTEN_OFF' && opening.balance > 0)) && (
            <View style={styles.mark}>
              <Pill label={debtStateOf(opening.state).label} tone={debtStateOf(opening.state).tone} />
            </View>
          )}
          <Row label="Abonado" value={purchaseMoney(opening.paid)} />
          <Row label="Falta" value={purchaseMoney(opening.balance)} strong />
          {opening.notes && <Row label="Nota" value={opening.notes} />}
          <Row label="Anotado" value={`${dayText(bogotaDay(opening.createdAt))} · ${opening.createdBy.name}`} />
        </View>

        <Section title="Abonos">
          {opening.payments.length === 0 ? (
            <Text style={{ color: colors.textMuted }}>Todavía no hay abonos.</Text>
          ) : (
            <>
              <Rows>
                {opening.payments.map((payment, index) => (
                  <PaymentRow key={payment.id} payment={payment} store={opening.store.name} first={index === 0} onEdit={() => setEditing(payment)} onDelete={() => setDeleting(payment)} />
                ))}
              </Rows>
              <Text style={[styles.small, { color: colors.textMuted }]}>Cada abono se corrige o se borra mientras su turno siga abierto.</Text>
            </>
          )}
        </Section>

        {(opening.payments.length > 0 || !owner) && (
          <View style={styles.info}>
            <SymbolView name={{ ios: 'info.circle', android: 'info', web: 'info' }} tintColor={colors.textMuted} size={16} />
            <Text style={[styles.small, { color: colors.text }]}>
              {!owner
                ? opening.payments.length > 0
                  ? 'Solo el propietario edita o borra un saldo inicial, y no si ya tiene abonos.'
                  : 'Solo el propietario anota, edita o borra saldos iniciales.'
                : 'Ya tiene abonos: no se puede editar ni borrar.'}
            </Text>
          </View>
        )}
        {canWriteOff && <Button title="Dar por perdido" variant="danger" onPress={() => setSheet('write')} />}
        {changeable && (
          <Button
            title="Borrar saldo inicial"
            variant="danger"
            onPress={() => {
              remove.reset();
              setRemoving(true);
            }}
          />
        )}
      </ScrollView>
      {opening.balance > 0 && (
        <View style={[styles.footer, { backgroundColor: colors.card, borderTopColor: colors.border }]}>
          <View style={styles.footerButton}>
            <Button title="Recibir abono" onPress={() => (opening.writeOff ? setRecovering(opening.writeOff) : setReceiving(true))} />
          </View>
        </View>
      )}
      <Notice />
      {removing && (
        <Sheet title={`¿Borrar el saldo inicial de ${name}?`} onClose={() => setRemoving(false)}>
          <Text style={{ color: colors.text }}>{deleteText(opening.amount)}</Text>
          {remove.isError && (
            <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
              {failureOf(remove.error)}
            </Text>
          )}
          <Button
            title="Borrar"
            variant="destructive"
            loading={remove.isPending}
            onPress={() =>
              remove.mutate(undefined, {
                onSuccess: () => {
                  setRemoving(false);
                  announce('Saldo inicial borrado.');
                  router.replace('/accounts-receivable');
                },
              })
            }
          />
          <Button title="No" variant="outline" disabled={remove.isPending} onPress={() => setRemoving(false)} />
        </Sheet>
      )}
      {sheet === 'write' && <WriteOffSheet subject={subject} onClose={() => setSheet(null)} />}
      {sheet === 'undo' && (
        <UndoWriteOffSheet subject={subject} dueDate={opening.dueDate} overdue={isPastDueDay(opening.dueDate)} onClose={() => setSheet(null)} />
      )}
      {recovering && (
        <RecoverySheet subject={{ kind: 'OPENING_BALANCE', id: opening.id, title: name, writeOff: opening.writeOff ?? recovering }} onClose={() => setRecovering(null)} />
      )}
      {receiving && <ReceiveOpeningPaymentSheet opening={opening} onClose={() => setReceiving(false)} />}
      {editing && <EditOpeningPaymentSheet opening={opening} payment={editing} onClose={() => setEditing(null)} />}
      {deleting && <DeleteOpeningPaymentSheet opening={opening} payment={deleting} onClose={() => setDeleting(null)} />}
    </View>
  );
}

function PaymentRow({ payment, store, first, onEdit, onDelete }: { payment: Payment; store: string; first: boolean; onEdit: () => void; onDelete: () => void }) {
  const colors = useColors();
  const { name, type } = payment.paymentMethod;
  return (
    <View
      accessible={false}
      style={[styles.payment, !first && { borderTopWidth: 1, borderTopColor: colors.border }]}>
      <View
        accessible
        accessibilityLabel={`Abono de ${purchaseMoney(payment.amount)}, ${paymentTitle(payment).replace(' · ', ', ')}, ${store}`}
        style={styles.line}>
        <View style={styles.grow}>
          <Text style={[styles.strong, { color: colors.text }]}>{paymentTitle(payment)}</Text>
          <Text style={[styles.small, { color: colors.textMuted }]}>{store}</Text>
        </View>
        <Text style={[styles.strong, { color: colors.text }]}>{purchaseMoney(payment.amount)}</Text>
      </View>
      {!payment.lockReason && (
        <View style={styles.actions}>
          {type !== 'CREDIT' && <IconAction label={`Editar abono de ${name}`} icon={{ ios: 'pencil', android: 'edit', web: 'edit' }} color={colors.textMuted} onPress={onEdit} />}
          <IconAction label={`Eliminar abono de ${name}`} icon={{ ios: 'trash', android: 'delete', web: 'delete' }} color={colors.destructive} onPress={onDelete} />
        </View>
      )}
      {payment.lockReason && (
        <View style={styles.info}>
          <SymbolView name={{ ios: 'info.circle', android: 'info', web: 'info' }} tintColor={colors.textMuted} size={14} />
          <Text style={[styles.small, styles.grow, { color: colors.textMuted }]}>{payment.lockReason}</Text>
        </View>
      )}
    </View>
  );
}

function IconAction({ label, icon, color, onPress }: { label: string; icon: SymbolViewProps['name']; color: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} hitSlop={{ top: 6, bottom: 6 }} onPress={onPress} style={styles.action}>
      <SymbolView name={icon} tintColor={color} size={20} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  message: { padding: 16, gap: 12, justifyContent: 'center' },
  content: { padding: 16, gap: 16, width: '100%', maxWidth: 432, alignSelf: 'center' },
  notice: { fontSize: 14 },
  mark: { flexDirection: 'row', justifyContent: 'flex-end' },
  identity: { gap: 2 },
  name: { fontSize: 22, fontWeight: '700' },
  card: { borderWidth: 1, borderRadius: radius.card, padding: 16, gap: 12 },
  payment: { padding: 12, gap: 8 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  grow: { flex: 1 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end' },
  action: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  info: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  strong: { fontSize: 15, fontWeight: '600' },
  small: { fontSize: 13 },
  footer: { borderTopWidth: 1, padding: 16 },
  footerButton: { width: '100%', maxWidth: 432, alignSelf: 'center' },
});
