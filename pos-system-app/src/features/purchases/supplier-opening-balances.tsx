import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { ReadFailure } from '@/features/customers/read-failure';
import { DetailCard } from '@/features/customers/detail-card';
import { Button } from '@/ui/button';
import { useColors } from '@/ui/theme';
import { openingBalanceTitle } from './opening-balance';
import { OpeningBalanceSheet } from './opening-balance-sheet';
import { purchaseMoney, purchaseStateOf } from './purchase-payments';
import { StatusBadge } from './status';
import { usePurchases } from './use-purchases';

const openDetail = (balance: { id: string }) => router.push({ pathname: '/purchases/[id]', params: { id: balance.id } });

export function AddOpeningBalance({ supplier }: { supplier: { id: string; name: string } }) {
  const [creating, setCreating] = useState(false);
  return (
    <>
      <Button title="Anotar saldo inicial" variant="outline" onPress={() => setCreating(true)} />
      {creating && <OpeningBalanceSheet supplier={supplier} onClose={() => setCreating(false)} onCreated={openDetail} />}
    </>
  );
}

export function SupplierOpeningBalances({ supplier }: { supplier: { id: string; name: string } }) {
  const colors = useColors();
  const balances = usePurchases({ kind: 'OPENING_BALANCE', supplierId: supplier.id });
  const items = balances.data?.pages.flatMap((page) => page.data) ?? [];

  return (
    <DetailCard>
      <Text accessibilityRole="header" style={[styles.heading, { color: colors.text }]}>
        Saldos iniciales
      </Text>
      {balances.isPending && <ActivityIndicator color={colors.primary} />}
      {balances.isError && <ReadFailure read={balances} />}
      {balances.isSuccess && items.length === 0 && (
        <Text style={{ color: colors.textMuted }}>
          ¿Le debías algo antes de usar POS? Anótalo con su monto y su fecha; después registras los pagos igual que en una compra.
        </Text>
      )}
      {items.map((balance) => {
        const title = balance.balanceDate ? openingBalanceTitle(balance.balanceDate) : 'Saldo inicial';
        const state = purchaseStateOf(balance);
        return (
          <Pressable
            key={balance.id}
            accessibilityRole="button"
            accessibilityLabel={`${title}, Saldo por pagar ${purchaseMoney(balance.balance)}, ${state.label}`}
            onPress={() => openDetail(balance)}
            style={[styles.row, { borderColor: colors.border }]}>
            <View style={styles.text}>
              <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
              <Text style={[styles.small, { color: colors.textMuted }]}>
                Monto {purchaseMoney(balance.total)} · pagado {purchaseMoney(balance.paid)}
              </Text>
            </View>
            <View style={styles.amount}>
              <Text style={[styles.title, { color: colors.text }]}>{purchaseMoney(balance.balance)}</Text>
              <StatusBadge purchase={balance} />
            </View>
          </Pressable>
        );
      })}
      <AddOpeningBalance supplier={supplier} />
    </DetailCard>
  );
}

const styles = StyleSheet.create({
  heading: { fontSize: 16, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, borderTopWidth: 1, paddingTop: 12 },
  text: { flex: 1, gap: 2 },
  amount: { alignItems: 'flex-end', gap: 4 },
  title: { fontSize: 15, fontWeight: '600' },
  small: { fontSize: 13 },
});
