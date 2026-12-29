import type { CustomerAccount } from '@pos/dto-types';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Notice } from '@/features/expenses/notice';
import { purchaseMoney } from '@/features/purchases/purchase-payments';
import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { useKnownRole } from '@/features/session/app-session';
import { Pill, Rows, Section } from '../accounts-payable/payables-ui';
import { CollectionSheet } from './collection-sheet';
import { collectionErrorText, collectionTargetOf, noPhoneText } from './collection';
import { refreshCollection, useCollectionMessage } from './use-collection';
import {
  accountSubtitle,
  accountTitle,
  debtLine,
  debtStateOf,
  debtTitle,
  noDebtsText,
  paymentSubtitle,
  paymentTitle,
  WITHOUT_CUSTOMER_TARGET,
} from './figures';
import { SplitAbonoSheet } from './split-abono-sheet';
import { markedDay, writtenOffRowNote } from './write-off';
import { askReceivableAgain, useCustomerAccount } from './use-accounts-receivable';

export function CustomerAccountScreen() {
  const colors = useColors();
  const { target } = useLocalSearchParams<{ target: string }>();
  const account = useCustomerAccount(target);
  const reread = useCallback(() => void askReceivableAgain(), []);
  useFocusEffect(reread);

  if (account.isPending) {
    return (
      <View style={[styles.fill, styles.center, { backgroundColor: colors.page }]}>
        <ActivityIndicator accessibilityLabel="Cargando la cuenta" color={colors.primary} />
      </View>
    );
  }
  const failure = account.isError && (
    <>
      <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
        {failureOf(account.error)}
      </Text>
      <Button title="Reintentar" loading={account.isFetching} onPress={() => void account.refetch()} />
    </>
  );
  if (!account.data) {
    return <View style={[styles.fill, styles.message, { backgroundColor: colors.page }]}>{failure}</View>;
  }
  return <Detail account={account.data} withoutCustomer={target === WITHOUT_CUSTOMER_TARGET} notice={failure} refreshing={account.isRefetching} onRefresh={reread} />;
}

interface DetailProps {
  account: CustomerAccount;
  withoutCustomer: boolean;
  notice: React.ReactNode;
  refreshing: boolean;
  onRefresh: () => void;
}

function Detail({ account, withoutCustomer, notice, refreshing, onRefresh }: DetailProps) {
  const colors = useColors();
  const { customer, store, summary } = account;
  const lost = account.writtenOff;
  const balance = purchaseMoney(summary.balance);
  const title = accountTitle(customer);
  const subtitle = accountSubtitle(customer);
  const [receiving, setReceiving] = useState(false);
  const [collecting, setCollecting] = useState(false);
  const canReceive = customer !== null && summary.balance > 0;
  const collection = useCollectionMessage(collectionTargetOf(customer, summary.balance));
  useFocusEffect(refreshCollection);
  const canCollect = canReceive && collection.isSuccess && !collection.data.unavailable;
  const owner = useKnownRole() === 'OWNER';

  return (
    <View style={[styles.fill, { backgroundColor: colors.page }]}>
      <Stack.Screen options={{ title: withoutCustomer ? WITHOUT_TITLE : 'Cliente' }} />
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
        {notice}
        {withoutCustomer ? (
          <Info text="Ventas viejas a crédito sin cliente. Pueden ser personas distintas: abona cada venta por separado." />
        ) : (
          <View style={styles.identity}>
            <View style={styles.nameLine}>
              <Text accessibilityRole="header" style={[styles.name, { color: colors.text }]}>
                {title}
              </Text>
              {customer && !customer.isActive && <Pill label="Desactivado" tone="plain" />}
            </View>
            {subtitle !== '' && <Text style={{ color: colors.textMuted }}>{subtitle}</Text>}
          </View>
        )}

        {store && (
          <Info
            text={
              customer
                ? `Ves solo lo que ${customer.firstName} debe en ${store.name}.`
                : `Ves solo las ventas sin cliente de ${store.name}.`
            }
          />
        )}
        {customer && !customer.isActive && (
          <Info text="Está desactivado: no se le puede vender, pero sí recibirle abonos." />
        )}
        {canReceive && collection.isError && (
          <View style={styles.info}>
            <Text accessibilityRole="alert" style={[styles.infoText, { color: colors.destructive }]}>
              {collectionErrorText}
            </Text>
            <Button title="Reintentar" variant="outline" loading={collection.isFetching} onPress={() => void collection.refetch()} />
          </View>
        )}
        {customer && collection.data?.unavailable === 'NO_PHONE' && (
          <View style={styles.info}>
            <SymbolView name={{ ios: 'info.circle', android: 'info' }} tintColor={colors.textMuted} size={18} />
            <Text style={[styles.infoText, { color: colors.text }]}>
              {noPhoneText}
              {owner && (
                <Text
                  accessibilityRole="link"
                  onPress={() => router.push({ pathname: '/customers/edit/[id]', params: { id: customer.id } })}
                  style={styles.link}>
                  {' Editar cliente'}
                </Text>
              )}
            </Text>
          </View>
        )}

        <View
          accessible
          accessibilityLabel={`Saldo por cobrar: ${balance}`}
          style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.caption, { color: colors.textMuted }]}>Saldo por cobrar</Text>
          <Text style={[styles.big, { color: colors.text }]}>{balance}</Text>
          <View style={styles.pills}>
            {summary.overdue > 0 && <Pill label={`Vencido ${purchaseMoney(summary.overdue)}`} tone="danger" />}
            {summary.upcoming.amount > 0 && (
              <Pill label={`Próximos 7 días: ${purchaseMoney(summary.upcoming.amount)}`} tone="plain" />
            )}
            {lost.summary.stillLost > 0 && <Pill label={`Perdido ${purchaseMoney(lost.summary.stillLost)}`} tone="muted" />}
          </View>
        </View>

        <Section title={withoutCustomer ? 'Ventas' : 'Lo que debe'}>
          {account.debts.length === 0 ? (
            <Text style={{ color: colors.textMuted }}>{noDebtsText(customer, store)}</Text>
          ) : (
            <Rows>
              {account.debts.map((debt, index) => (
                <DebtRow key={debt.saleId ?? debt.openingBalanceId ?? index} debt={debt} first={index === 0} />
              ))}
            </Rows>
          )}
        </Section>

        {lost.rows.length > 0 && (
          <Section title="Saldos perdidos">
            <Rows>
              {lost.rows.map((row, index) => (
                <LostRow key={`${row.kind}-${row.id}`} row={row} first={index === 0} />
              ))}
            </Rows>
            <Text style={[styles.caption, { color: colors.textMuted }]}>No suman en lo que debe ni entran en el abono repartido.</Text>
          </Section>
        )}

        <Section title="Abonos">
          {account.payments.length === 0 ? (
            <Text style={{ color: colors.textMuted }}>Todavía no hay abonos.</Text>
          ) : (
            <Rows>
              {account.payments.map((payment, index) => (
                <PaymentRow key={payment.id} payment={payment} first={index === 0} />
              ))}
            </Rows>
          )}
          {account.payments.length >= 50 && (
            <Text style={[styles.caption, { color: colors.textMuted }]}>Se muestran los 50 abonos más recientes.</Text>
          )}
        </Section>
      </ScrollView>
      {canReceive && (
        <View style={[styles.footer, { backgroundColor: colors.card, borderTopColor: colors.border }]}>
          <View style={styles.footerRow}>
            {canCollect && (
              <View style={styles.footerSide}>
                <Button title="WhatsApp" variant="outline" accessibilityLabel="Cobrar por WhatsApp" onPress={() => setCollecting(true)} />
              </View>
            )}
            <View style={styles.footerButton}>
              <Button title="Recibir abono" onPress={() => setReceiving(true)} />
            </View>
          </View>
        </View>
      )}
      <Notice />
      {collecting && customer && (
        <CollectionSheet customerId={customer.id} name={accountTitle(customer)} onClose={() => setCollecting(false)} />
      )}
      {receiving && customer && (
        <SplitAbonoSheet customer={customer} balance={summary.balance} store={store} onClose={() => setReceiving(false)} />
      )}
    </View>
  );
}

const WITHOUT_TITLE = 'Sin cliente';

function Info({ text }: { text: string }) {
  const colors = useColors();
  return (
    <View style={styles.info}>
      <SymbolView name={{ ios: 'info.circle', android: 'info' }} tintColor={colors.textMuted} size={18} />
      <Text style={[styles.infoText, { color: colors.text }]}>{text}</Text>
    </View>
  );
}

function DebtRow({ debt, first }: { debt: CustomerAccount['debts'][number]; first: boolean }) {
  const colors = useColors();
  const state = debtStateOf(debt.state);
  const title = debtTitle(debt);
  const body = (
    <>
      <View style={styles.line}>
        <Text style={[styles.strong, styles.shrink, { color: colors.text }]}>{title}</Text>
        <Text style={[styles.strong, { color: colors.text }]}>{purchaseMoney(debt.balance)}</Text>
      </View>
      <View style={styles.line}>
        <Text style={[styles.small, styles.shrink, { color: debt.state === 'OVERDUE' ? colors.down : colors.textMuted }]}>{debtLine(debt)}</Text>
        <Pill label={state.label} tone={state.tone} />
      </View>
    </>
  );
  const rowStyle = [styles.row, !first && { borderTopWidth: 1, borderTopColor: colors.border }];
  const label = `${debt.saleId ? `Venta ${debt.saleNumber}` : 'Saldo inicial'}, ${debt.store.name}, ${state.label}, ${debtLine(debt).replace(' · ', ', ').toLowerCase()}, falta ${purchaseMoney(debt.balance)}`;
  const { saleId, openingBalanceId } = debt;
  if (!saleId && !openingBalanceId) {
    return (
      <View accessible accessibilityLabel={label} style={rowStyle}>
        {body}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() =>
        saleId
          ? router.push({ pathname: '/sales/[id]', params: { id: saleId } })
          : router.push({ pathname: '/accounts-receivable/opening/[id]', params: { id: openingBalanceId ?? '' } })
      }
      style={rowStyle}>
      {body}
    </Pressable>
  );
}

function LostRow({ row, first }: { row: CustomerAccount['writtenOff']['rows'][number]; first: boolean }) {
  const colors = useColors();
  const title = row.kind === 'SALE' ? `${row.number ?? 'Venta'} · ${row.store.name}` : `Saldo inicial · ${row.store.name}`;
  const note = `Desde el ${markedDay(row.markedAt)} · ${row.reason}`;
  const amount = purchaseMoney(row.lost);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}, perdido ${amount}, ${note}${row.recovered > 0 ? `, ${writtenOffRowNote(row).toLowerCase()}` : ''}`}
      onPress={() =>
        row.kind === 'SALE'
          ? router.push({ pathname: '/sales/[id]', params: { id: row.id } })
          : router.push({ pathname: '/accounts-receivable/opening/[id]', params: { id: row.id } })
      }
      style={[styles.row, !first && { borderTopWidth: 1, borderTopColor: colors.border }]}>
      <View style={styles.line}>
        <Text style={[styles.strong, styles.shrink, { color: colors.text }]}>{title}</Text>
        <Text style={[styles.strong, { color: colors.text }]}>{amount}</Text>
      </View>
      <View style={styles.line}>
        <Text numberOfLines={2} style={[styles.small, styles.shrink, { color: colors.textMuted }]}>
          {note}
        </Text>
        <Pill label="Perdido" tone="muted" />
      </View>
      {row.recovered > 0 && <Text style={[styles.small, { color: colors.successText }]}>{writtenOffRowNote(row)}</Text>}
    </Pressable>
  );
}

function PaymentRow({ payment, first }: { payment: CustomerAccount['payments'][number]; first: boolean }) {
  const colors = useColors();
  const saleId = payment.sale?.id;
  const target = payment.sale ? `a la venta ${payment.sale.saleNumber}` : 'al saldo inicial';
  const body = (
    <>
      <View style={styles.line}>
        <Text style={[styles.strong, styles.shrink, { color: colors.text }]}>{paymentTitle(payment)}</Text>
        <Text style={[styles.strong, { color: colors.text }]}>{purchaseMoney(payment.amount)}</Text>
      </View>
      <Text style={[styles.small, { color: colors.textMuted }]}>{paymentSubtitle(payment)}</Text>
    </>
  );
  const rowStyle = [styles.row, !first && { borderTopWidth: 1, borderTopColor: colors.border }];
  const label = `Abono de ${purchaseMoney(payment.amount)} ${target}, ${paymentTitle(payment).replace(' · ', ', ')}, ${payment.store.name}${payment.allocationId ? ', repartido' : ''}`;
  if (!saleId) {
    return (
      <View accessible accessibilityLabel={label} style={rowStyle}>
        {body}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => router.push({ pathname: '/sales/[id]', params: { id: saleId } })}
      style={rowStyle}>
      {body}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center' },
  message: { padding: 16, gap: 12 },
  content: { padding: 16, gap: 16, width: '100%', maxWidth: 432, alignSelf: 'center' },
  identity: { gap: 2 },
  nameLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { fontSize: 22, fontWeight: '700', flexShrink: 1 },
  footer: { borderTopWidth: 1, padding: 16 },
  footerRow: { flexDirection: 'row', gap: 12, width: '100%', maxWidth: 432, alignSelf: 'center' },
  footerSide: { flexShrink: 0 },
  footerButton: { flex: 1 },
  link: { textDecorationLine: 'underline', fontWeight: '600' },
  info: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  infoText: { flex: 1, fontSize: 14 },
  card: { borderWidth: 1, borderRadius: radius.card, padding: 16, gap: 4 },
  caption: { fontSize: 13 },
  big: { fontSize: 32, fontWeight: '700' },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingTop: 4 },
  row: { padding: 12, gap: 4 },
  line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  strong: { fontSize: 15, fontWeight: '600' },
  shrink: { flexShrink: 1 },
  small: { fontSize: 13 },
});
