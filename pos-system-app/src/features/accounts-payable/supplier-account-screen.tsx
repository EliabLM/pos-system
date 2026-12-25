import type { SupplierAccount } from '@pos/dto-types';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { OwnerOnly } from '@/features/audit/owner-only';
import { Notice } from '@/features/expenses/notice';
import { purchaseMoney, purchaseStateOf } from '@/features/purchases/purchase-payments';
import { AddOpeningBalance } from '@/features/purchases/supplier-opening-balances';
import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { debtDetails, debtNote, debtStateOf, dayText, dueText, isoDayText, otherNote, otherTitle, paymentTargetText } from './figures';
import { Pill, Rows, Section } from './payables-ui';
import { SplitPaymentSheet } from './split-payment-sheet';
import { askPayablesAgain, useSupplierAccount } from './use-accounts-payable';

export function SupplierAccountScreen() {
  return (
    <OwnerOnly>
      <FoundSupplier />
    </OwnerOnly>
  );
}

function FoundSupplier() {
  const colors = useColors();
  const { supplierId } = useLocalSearchParams<{ supplierId: string }>();
  const account = useSupplierAccount(supplierId);
  const reread = useCallback(() => void askPayablesAgain(), []);
  useFocusEffect(reread);

  if (account.isPending) {
    return (
      <View style={[styles.fill, styles.center, { backgroundColor: colors.page }]}>
        <ActivityIndicator accessibilityLabel="Cargando el proveedor" color={colors.primary} />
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
  return (
    <Detail
      account={account.data}
      notice={failure}
      refreshing={account.isRefetching}
      onRefresh={reread}
      refreshBalance={async () => (await account.refetch()).data?.balance}
    />
  );
}

interface DetailProps {
  account: SupplierAccount;
  notice: React.ReactNode;
  refreshing: boolean;
  onRefresh: () => void;
  refreshBalance: () => Promise<number | undefined>;
}

function Detail({ account, notice, refreshing, onRefresh, refreshBalance }: DetailProps) {
  const colors = useColors();
  const [paying, setPaying] = useState(false);
  const { supplier } = account;
  const contact = [supplier.contactName, supplier.taxId ? `NIT ${supplier.taxId}` : null].filter(Boolean).join(' · ');
  const balance = purchaseMoney(account.balance);

  return (
    <View style={[styles.fill, { backgroundColor: colors.page }]}>
      <Stack.Screen options={{ title: 'Proveedor' }} />
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
        {notice}
        <View style={styles.identity}>
          <View style={styles.nameLine}>
            <Text accessibilityRole="header" style={[styles.name, { color: colors.text }]}>
              {supplier.name}
            </Text>
            {!supplier.isActive && <Pill label="Desactivado" tone="plain" />}
          </View>
          {contact !== '' && <Text style={{ color: colors.textMuted }}>{contact}</Text>}
        </View>

        {!supplier.isActive && (
          <Text style={[styles.info, { color: colors.text }]}>
            Está desactivado: no aparece al crear compras, pero puedes seguir registrándole pagos. No se puede borrar si tiene compras o saldos iniciales.
          </Text>
        )}

        <View
          accessible
          accessibilityLabel={`Saldo por pagar: ${balance}`}
          style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.caption, { color: colors.textMuted }]}>Saldo por pagar</Text>
          <Text style={[styles.big, { color: colors.text }]}>{balance}</Text>
          <View style={styles.pills}>
            {account.overdue > 0 && <Pill label={`Vencido ${purchaseMoney(account.overdue)}`} tone="danger" />}
            {account.next ? (
              <Pill label={dueText({ overdue: 0, next: account.next })} tone="plain" />
            ) : account.balance > 0 && account.overdue === 0 ? (
              <Pill label="Sin plan · nunca sale vencido" tone="plain" />
            ) : null}
          </View>
        </View>

        <Section title="Lo que le debes">
          {account.debts.length === 0 ? (
            <Text style={{ color: colors.textMuted }}>No le debes nada a este proveedor.</Text>
          ) : (
            <Rows>
              {account.debts.map((debt, index) => {
                const state = debtStateOf(debt);
                const title = debt.kind === 'OPENING_BALANCE' && debt.balanceDate ? `Saldo inicial · ${dayText(debt.balanceDate)}` : `${debt.purchaseNumber} · ${isoDayText(debt.purchaseDate)}`;
                const note = debtNote(debt);
                const details = debtDetails(debt);
                return (
                  <PurchaseLink
                    key={debt.id}
                    id={debt.id}
                    first={index === 0}
                    label={`${title}, ${purchaseMoney(debt.balance)}, ${state.label}, ${[note, ...details].join(', ')}`}
                    title={title}
                    note={note}
                    details={details}
                    amount={purchaseMoney(debt.balance)}
                    pill={<Pill label={state.label} tone={state.tone} />}
                  />
                );
              })}
            </Rows>
          )}
        </Section>

        <AddOpeningBalance supplier={{ id: supplier.id, name: supplier.name }} />

        {account.others.length > 0 && (
          <Section title="Otras compras">
            <Rows>
              {account.others.map((other, index) => {
                const state = purchaseStateOf({ status: other.status, paymentStatus: other.paymentStatus, overdue: 0 });
                const title = otherTitle(other);
                const note = otherNote(other);
                return (
                  <PurchaseLink
                    key={other.id}
                    id={other.id}
                    first={index === 0}
                    label={`${title}, ${purchaseMoney(other.total)}, ${state.label}, ${note}`}
                    title={title}
                    note={note}
                    amount={purchaseMoney(other.total)}
                    pill={<Pill label={state.label} tone={state.tone} />}
                  />
                );
              })}
            </Rows>
          </Section>
        )}

        {account.discounts.length > 0 && (
          <Section title="Rebajas">
            <Rows>
              {account.discounts.map((discount, index) => (
                <PurchaseLink
                  key={discount.id}
                  id={discount.purchaseId}
                  first={index === 0}
                  label={`${dayText(discount.discountDate)}, ${purchaseMoney(discount.amount)}, ${discount.reason}`}
                  title={`${dayText(discount.discountDate)} · Rebaja`}
                  note={`${discount.reason} · ${discount.kind === 'OPENING_BALANCE' && discount.balanceDate ? `Saldo inicial ${dayText(discount.balanceDate)}` : discount.purchaseNumber}`}
                  amount={purchaseMoney(discount.amount)}
                />
              ))}
            </Rows>
          </Section>
        )}

        <Section title="Pagos recientes">
          {account.payments.length === 0 ? (
            <Text style={{ color: colors.textMuted }}>Todavía no hay pagos.</Text>
          ) : (
            <Rows>
              {account.payments.map((payment, index) => (
                <PurchaseLink
                  key={payment.id}
                  id={payment.purchaseId}
                  first={index === 0}
                  label={`${dayText(payment.paymentDate)}, ${payment.paymentMethod.name}, ${purchaseMoney(payment.amount)}, ${paymentTargetText(payment)}`}
                  title={`${dayText(payment.paymentDate)} · ${payment.paymentMethod.name}`}
                  note={paymentTargetText(payment)}
                  amount={purchaseMoney(payment.amount)}
                />
              ))}
            </Rows>
          )}
        </Section>
      </ScrollView>
      {account.debts.length > 0 && (
        <View style={[styles.footer, { backgroundColor: colors.card, borderTopColor: colors.border }]}>
          <Button title="Registrar pago" onPress={() => setPaying(true)} />
        </View>
      )}
      <Notice />
      {paying && (
        <SplitPaymentSheet
          supplier={{ id: supplier.id, name: supplier.name }}
          balance={account.balance}
          refreshBalance={refreshBalance}
          onClose={() => setPaying(false)}
        />
      )}
    </View>
  );
}

interface PurchaseLinkProps {
  id: string;
  first: boolean;
  label: string;
  title: string;
  note: string;
  details?: string[];
  amount: string;
  pill?: React.ReactNode;
}

function PurchaseLink({ id, first, label, title, note, details, amount, pill }: PurchaseLinkProps) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => router.push({ pathname: '/purchases/[id]', params: { id } })}
      style={[styles.row, !first && { borderTopWidth: 1, borderTopColor: colors.border }]}>
      <View style={styles.line}>
        <Text style={[styles.strong, styles.shrink, { color: colors.text }]}>{title}</Text>
        <Text style={[styles.strong, { color: colors.text }]}>{amount}</Text>
      </View>
      <View style={styles.line}>
        <Text style={[styles.small, styles.shrink, { color: colors.textMuted }]}>{note}</Text>
        {pill}
      </View>
      {details?.map((detail) => (
        <Text key={detail} style={[styles.small, { color: colors.textMuted }]}>{detail}</Text>
      ))}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center' },
  message: { padding: 16, gap: 12 },
  content: { padding: 16, gap: 16, width: '100%', maxWidth: 432, alignSelf: 'center', paddingBottom: 32 },
  identity: { gap: 4 },
  nameLine: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  name: { fontSize: 22, fontWeight: '700', flexShrink: 1 },
  info: { fontSize: 14 },
  card: { borderWidth: 1, borderRadius: radius.card, padding: 16, gap: 4 },
  caption: { fontSize: 13 },
  big: { fontSize: 32, fontWeight: '700' },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingTop: 4 },
  row: { padding: 12, gap: 4 },
  line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  strong: { fontSize: 15, fontWeight: '600' },
  shrink: { flexShrink: 1 },
  small: { fontSize: 13 },
  footer: { padding: 16, borderTopWidth: 1 },
});
